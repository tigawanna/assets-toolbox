package headless

import (
	"io"
	"net/http"
	"strings"
	"testing"
)

func TestServeStdioAnswersEachLine(t *testing.T) {
	echo := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		_, _ = w.Write(body)
	})
	var out strings.Builder
	in := strings.NewReader("{\"id\":1}\n\n  {\"id\":2}  \n")
	if err := ServeStdio(echo, in, &out); err != nil {
		t.Fatal(err)
	}
	if got, want := out.String(), "{\"id\":1}\n{\"id\":2}\n"; got != want {
		t.Fatalf("out = %q, want %q", got, want)
	}
}

func TestServeStdioReportsOverlongLine(t *testing.T) {
	in := strings.NewReader(strings.Repeat("x", maxStdioLine+1) + "\n")
	if err := ServeStdio(http.NotFoundHandler(), in, io.Discard); err == nil {
		t.Fatal("want an error for a line over the limit")
	}
}
