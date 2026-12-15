// Private child pipes only. No WebView command can return a password.
use security_framework::{
    item::{ItemClass, ItemSearchOptions},
    passwords::{delete_generic_password, get_generic_password, set_generic_password},
};
use serde_json::{json, Value};
use std::io::{BufRead, Write};

const SERVICE: &str = if tauri::is_dev() {
    "com.szhjia.skydive-voice.dev"
} else {
    "com.szhjia.skydive-voice"
};
const ACCOUNT: &str = "OpenAI";
const NOT_FOUND: i32 = -25300;

fn operate(request: &Value) -> Option<Value> {
    match request["op"].as_str()? {
        "status" => {
            let found = ItemSearchOptions::new()
                .class(ItemClass::generic_password())
                .service(SERVICE)
                .account(ACCOUNT)
                .load_attributes(true)
                .search();
            match found {
                Ok(items) => Some(json!(!items.is_empty())),
                Err(e) if e.code() == NOT_FOUND => Some(json!(false)),
                _ => None,
            }
        }
        "save" => {
            let key = request["value"].as_str()?;
            if !(1..=512).contains(&key.len()) || !key.bytes().all(|b| b.is_ascii_graphic()) {
                return None;
            }
            set_generic_password(SERVICE, ACCOUNT, key.as_bytes()).ok()?;
            Some(json!(true))
        }
        "clear" => match delete_generic_password(SERVICE, ACCOUNT) {
            Ok(()) => Some(json!(true)),
            Err(e) if e.code() == NOT_FOUND => Some(json!(true)),
            _ => None,
        },
        "use" => Some(json!(String::from_utf8(
            get_generic_password(SERVICE, ACCOUNT).ok()?
        )
        .ok()?)),
        _ => None,
    }
}

pub fn serve(
    reader: impl BufRead,
    writer: std::sync::Arc<std::sync::Mutex<Option<std::process::ChildStdin>>>,
) {
    for line in reader.lines() {
        let Ok(line) = line else { break };
        let result = serde_json::from_str(&line).ok().as_ref().and_then(operate);
        let mut pipe = writer.lock().unwrap();
        let Some(input) = pipe.as_mut() else { break };
        if writeln!(input, "{}", json!(result)).is_err() {
            break;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reject_invalid_requests_before_touching_keychain() {
        for request in [
            json!({"op":"exec"}),
            json!({"op":"save","value":"bad key"}),
            json!({"op":"save","value":""}),
        ] {
            assert!(operate(&request).is_none());
        }
    }
}
