"""Loopback-only static server for Playwright."""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import sys

class Handler(SimpleHTTPRequestHandler):
    def copyfile(self, source, outputfile):
        try:
            super().copyfile(source, outputfile)
        except (BrokenPipeError, ConnectionResetError):
            self.close_connection = True
            self.log_message("Client disconnected during response")

if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1", 4173), Handler) as server:
        server.serve_forever()
