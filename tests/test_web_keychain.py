"""Fake credentials and mocked Security calls only. No user Keychain access."""
import ctypes
import sys
import unittest
from unittest.mock import Mock
from web_keychain import WebKeychain, NOT_FOUND


@unittest.skipUnless(sys.platform == 'darwin', 'macOS CoreFoundation')
class WebKeychainTests(unittest.TestCase):
    def setUp(self):
        self.api = Mock()
        self.vault = WebKeychain(security=self.api)
        self.profile = '8' * 64

    def test_save_update_status_use_and_clear(self):
        self.api.SecItemCopyMatching.side_effect = [NOT_FOUND, 0]
        self.assertFalse(self.vault.request(self.profile, 'status'))
        self.api.SecItemUpdate.side_effect = [NOT_FOUND, 0]
        self.api.SecItemAdd.return_value = 0
        self.assertTrue(self.vault.request(self.profile, 'save', 'fake-one'))
        self.assertTrue(self.vault.request(self.profile, 'save', 'fake-two'))
        self.assertEqual(self.api.SecItemAdd.call_count, 1)
        self.assertTrue(self.vault.request(self.profile, 'status'))
        def copy_fake_data(query, result):
            result._obj.value = self.vault.data(None, b'fake-two', 8)
            return 0
        self.api.SecItemCopyMatching.side_effect = copy_fake_data
        self.assertEqual(self.vault.request(self.profile, 'use'), 'fake-two')
        self.api.SecItemDelete.side_effect = [0, NOT_FOUND]
        self.assertTrue(self.vault.request(self.profile, 'clear'))
        self.assertTrue(self.vault.request(self.profile, 'clear'))

    def test_keychain_error_is_not_a_missing_item(self):
        self.api.SecItemCopyMatching.return_value = -1
        self.api.SecItemUpdate.return_value = -1
        self.api.SecItemDelete.return_value = -1
        for op in ('status', 'use', 'clear', 'save'):
            with self.assertRaises(OSError):
                self.vault.request(self.profile, op, 'fake')
        self.api.SecItemAdd.assert_not_called()
