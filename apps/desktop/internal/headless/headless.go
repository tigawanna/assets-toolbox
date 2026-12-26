// Package headless serves the app's HTTP API without a window, for MCP contract
// tests and agents that cannot open a WebKit window. Native dialogs are
// unavailable there; project assets are the only supported generation inputs.
package headless

import (
	"bufio"
	"bytes"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"

	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/httpx"
)

// maxStdioLine caps one JSON-RPC request read from stdin.
const maxStdioLine = httpx.MaxMCPBody

// ServeHTTP serves handler on addr until it fails.
func ServeHTTP(addr string, handler http.Handler) error {
	return http.ListenAndServe(addr, handler)
}

// ServeStdio answers newline-delimited JSON-RPC requests read from in by
// POSTing each one to the MCP handler, writing one response line per request
// to out. It returns when in ends, or with the error that stopped reading.
func ServeStdio(mcp http.Handler, in io.Reader, out io.Writer) error {
	scanner := bufio.NewScanner(in)
	scanner.Buffer(make([]byte, 0, 64*1024), maxStdioLine)
	for scanner.Scan() {
		line := bytes.TrimSpace(scanner.Bytes())
		if len(line) == 0 {
			continue
		}
		request := httptest.NewRequest(http.MethodPost, "/mcp", bytes.NewReader(line))
		request.Header.Set("Content-Type", "application/json")
		recorder := httptest.NewRecorder()
		mcp.ServeHTTP(recorder, request)
		if _, err := fmt.Fprintln(out, recorder.Body.String()); err != nil {
			return fmt.Errorf("write response: %w", err)
		}
	}
	if err := scanner.Err(); err != nil {
		return fmt.Errorf("read stdin: %w", err)
	}
	return nil
}
