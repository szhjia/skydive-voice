fn main() {
    println!("cargo:rerun-if-changed=src/window.m");
    cc::Build::new()
        .file("src/window.m")
        .flag("-fobjc-arc")
        .flag("-fblocks")
        .compile("sv_window");
    tauri_build::build()
}
