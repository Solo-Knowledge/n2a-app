package main

import (
	"bytes"
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
)

// Test binary tự đóng vai app Electron: với ELECTRON_RUN_AS_NODE=1 và N2A_FAKE_APP=1 nó in tham số (JSON)
// và nội dung stdin, rồi thoát với mã trong N2A_FAKE_EXIT.
func TestMain(m *testing.M) {
	if os.Getenv("N2A_FAKE_APP") == "1" {
		if os.Getenv("ELECTRON_RUN_AS_NODE") != "1" {
			os.Stderr.WriteString("thiếu ELECTRON_RUN_AS_NODE\n")
			os.Exit(99)
		}
		b, _ := json.Marshal(os.Args[1:])
		os.Stdout.Write(append(b, '\n'))
		in, _ := io.ReadAll(os.Stdin)
		os.Stdout.Write(in)
		os.Stderr.WriteString("loi\n")
		code, _ := strconv.Atoi(os.Getenv("N2A_FAKE_EXIT"))
		os.Exit(code)
	}
	os.Exit(m.Run())
}

func install(t *testing.T) string {
	t.Helper()
	dir := filepath.Join(t.TempDir(), "thư mục có dấu cách")
	if err := os.MkdirAll(filepath.Join(dir, "resources"), 0o755); err != nil {
		t.Fatal(err)
	}
	self, _ := os.Executable()
	data, err := os.ReadFile(self)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, appName()), data, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "resources", "cli.js"), []byte("//"), 0o644); err != nil {
		t.Fatal(err)
	}
	t.Setenv("N2A_FAKE_APP", "1")
	return dir
}

func TestArgsAndStdinPassThrough(t *testing.T) {
	dir := install(t)
	args := []string{"chapter", "add", "slug", "-", "--title", `Chương 5: 100% sức mạnh & ^bí! ẩn`, `a "b" c\`, ""}
	var out, errb bytes.Buffer
	code := run(dir, args, strings.NewReader("Xin chào\nthế giới"), &out, &errb)
	if code != 0 {
		t.Fatalf("mã thoát %d, stderr %q", code, errb.String())
	}
	line, rest, _ := strings.Cut(out.String(), "\n")
	var got []string
	if err := json.Unmarshal([]byte(line), &got); err != nil {
		t.Fatal(err)
	}
	want := append([]string{filepath.Join(dir, "resources", "cli.js")}, args...)
	if strings.Join(got, "\x00") != strings.Join(want, "\x00") {
		t.Fatalf("tham số %q, mong đợi %q", got, want)
	}
	if rest != "Xin chào\nthế giới" {
		t.Fatalf("stdin %q", rest)
	}
	if !strings.Contains(errb.String(), "loi") {
		t.Fatalf("stderr %q", errb.String())
	}
}

func TestExitCodes(t *testing.T) {
	dir := install(t)
	for _, want := range []int{0, 1, 2, 3, 130} {
		t.Setenv("N2A_FAKE_EXIT", strconv.Itoa(want))
		if got := run(dir, nil, strings.NewReader(""), io.Discard, io.Discard); got != want {
			t.Errorf("mã thoát %d, mong đợi %d", got, want)
		}
	}
}

func TestMissingFiles(t *testing.T) {
	dir := install(t)
	for _, rel := range []string{filepath.Join("resources", "cli.js"), appName()} {
		if err := os.Remove(filepath.Join(dir, rel)); err != nil {
			t.Fatal(err)
		}
		var errb bytes.Buffer
		if code := run(dir, nil, strings.NewReader(""), io.Discard, &errb); code != 2 {
			t.Errorf("thiếu %s: mã %d, mong đợi 2", rel, code)
		}
		if !strings.Contains(errb.String(), "không tìm thấy") {
			t.Errorf("thiếu %s: stderr %q", rel, errb.String())
		}
		// khôi phục cho vòng sau không cần: cả hai đều thiếu thì vẫn là 2
	}
}
