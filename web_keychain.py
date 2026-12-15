"""macOS Keychain adapter for the local development server only."""
from contextlib import ExitStack
from ctypes import CDLL, addressof, byref, c_int32, c_long, c_uint32, c_void_p, c_char_p, string_at
from hashlib import sha256

SERVICE = b'com.szhjia.skydive-voice.web'
NOT_FOUND = -25300


def _bind(lib, name, result, *args):
    fn = getattr(lib, name)
    fn.restype, fn.argtypes = result, args
    return fn


def _framework(name):
    return CDLL(f'/System/Library/Frameworks/{name}.framework/{name}')


class WebKeychain:
    """Scope generic passwords to one browser profile, separate from the native app."""
    def __init__(self, security=None):
        cf = _framework('CoreFoundation')
        sec = _framework('Security')
        ptr = c_void_p
        self.release = _bind(cf, 'CFRelease', None, ptr)
        self.string = _bind(cf, 'CFStringCreateWithCString', ptr, ptr, c_char_p, c_uint32)
        self.data = _bind(cf, 'CFDataCreate', ptr, ptr, c_char_p, c_long)
        self.length = _bind(cf, 'CFDataGetLength', c_long, ptr)
        self.bytes = _bind(cf, 'CFDataGetBytePtr', ptr, ptr)
        self.dictionary = _bind(cf, 'CFDictionaryCreateMutable', ptr, ptr, c_long, ptr, ptr)
        self.keys = addressof(ptr.in_dll(cf, 'kCFTypeDictionaryKeyCallBacks'))
        self.values = addressof(ptr.in_dll(cf, 'kCFTypeDictionaryValueCallBacks'))
        self.put = _bind(cf, 'CFDictionarySetValue', None, ptr, ptr, ptr)
        self.true = ptr.in_dll(cf, 'kCFBooleanTrue').value
        for name in ('Class', 'ClassGenericPassword', 'AttrAccount', 'AttrService',
                     'ValueData', 'ReturnData'):
            setattr(self, name, ptr.in_dll(sec, 'kSec' + name).value)
        # Tests inject a fake implementation for all four operations.
        self.find = _bind(security or sec, 'SecItemCopyMatching', c_int32, ptr, ptr)
        self.add = _bind(security or sec, 'SecItemAdd', c_int32, ptr, ptr)
        self.update = _bind(security or sec, 'SecItemUpdate', c_int32, ptr, ptr)
        self.delete = _bind(security or sec, 'SecItemDelete', c_int32, ptr)

    def request(self, profile, op, value=None):
        account = sha256(profile.encode('ascii')).hexdigest().encode('ascii')
        with ExitStack() as stack:
            # Balance each Create/Copy reference, including on errors.
            def own(ref):
                if not ref:
                    raise OSError()
                stack.callback(self.release, ref)
                return ref

            def dictionary():
                return own(self.dictionary(None, 0, self.keys, self.values))

            query = dictionary()
            self.put(query, self.Class, self.ClassGenericPassword)
            self.put(query, self.AttrService, own(self.string(None, SERVICE, 0x08000100)))
            self.put(query, self.AttrAccount, own(self.string(None, account, 0x08000100)))
            if op == 'status':
                status = self.find(query, None)
                if status == NOT_FOUND:
                    return False
            elif op == 'save':
                raw = value.encode('ascii')
                password = own(self.data(None, raw, len(raw)))
                changes = dictionary()
                self.put(changes, self.ValueData, password)
                status = self.update(query, changes)
                if status == NOT_FOUND:
                    self.put(query, self.ValueData, password)
                    status = self.add(query, None)
            elif op == 'clear':
                status = self.delete(query)
                if status == NOT_FOUND:
                    return True
            elif op == 'use':
                self.put(query, self.ReturnData, self.true)
                result = c_void_p()
                if self.find(query, byref(result)) != 0:
                    raise OSError()
                data = own(result.value)
                size = self.length(data)
                if not 1 <= size <= 512:
                    raise OSError()
                try:
                    return string_at(self.bytes(data), size).decode('ascii')
                except UnicodeError:
                    raise OSError() from None
            else:
                raise ValueError()
            if status:
                raise OSError()
            return True
