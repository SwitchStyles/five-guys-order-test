import io
import unittest
from unittest.mock import Mock
from http_server import Handler

class DisconnectTests(unittest.TestCase):
    def handler(self):
        h = Handler.__new__(Handler)
        h.close_connection = False
        h.log_message = Mock()
        return h

    def test_broken_pipe(self):
        h = self.handler()
        out = Mock()
        out.write.side_effect = BrokenPipeError()
        h.copyfile(io.BytesIO(b"test"), out)
        self.assertTrue(h.close_connection)
        h.log_message.assert_called_once()

    def test_connection_reset(self):
        h = self.handler()
        out = Mock()
        out.write.side_effect = ConnectionResetError()
        h.copyfile(io.BytesIO(b"test"), out)
        self.assertTrue(h.close_connection)

    def test_unexpected_error_propagates(self):
        h = self.handler()
        out = Mock()
        out.write.side_effect = OSError("disk failure")
        with self.assertRaisesRegex(OSError, "disk failure"):
            h.copyfile(io.BytesIO(b"test"), out)

    def test_normal_transfer(self):
        h = self.handler()
        out = io.BytesIO()
        h.copyfile(io.BytesIO(b"test"), out)
        self.assertEqual(out.getvalue(), b"test")
        self.assertFalse(h.close_connection)

if __name__ == "__main__":
    unittest.main()
