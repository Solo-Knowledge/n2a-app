// Launcher console của n2a (spec 3c, 3.2): bin\n2a.exe. Chạy CLI bằng chính Node trong Electron
// (ELECTRON_RUN_AS_NODE=1), nhưng như một chương trình console bình thường: chờ, có stdout/stderr,
// trả đúng mã thoát, không bị requestSingleInstanceLock chuyển sang cửa sổ app.
package main

import (
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"runtime"
)

// exitMissing là mã thoát khi không tìm thấy app hoặc cli.js (hoặc không chạy được).
const exitMissing = 2

func appName() string {
	if runtime.GOOS == "windows" {
		return "n2a.exe"
	}
	return "n2a"
}

// run chạy CLI. installDir là thư mục cài đặt (cha của bin\). Trả mã thoát của tiến trình con.
func run(installDir string, args []string, stdin io.Reader, stdout, stderr io.Writer) int {
	app := filepath.Join(installDir, appName())
	cli := filepath.Join(installDir, "resources", "cli.js")
	for _, p := range []string{app, cli} {
		if st, err := os.Stat(p); err != nil || st.IsDir() {
			fmt.Fprintf(stderr, "n2a: không tìm thấy %s. Hãy cài lại n2a.\n", p)
			return exitMissing
		}
	}
	cmd := exec.Command(app, append([]string{cli}, args...)...)
	cmd.Env = append(os.Environ(), "ELECTRON_RUN_AS_NODE=1")
	cmd.Stdin, cmd.Stdout, cmd.Stderr = stdin, stdout, stderr

	// Ctrl+C: launcher không tự chết; tiến trình con (cùng nhóm console) tự xử lý và trả 130.
	sig := make(chan os.Signal, 4)
	signal.Notify(sig, os.Interrupt)
	defer signal.Stop(sig)
	go func() {
		for range sig {
		}
	}()

	if err := cmd.Start(); err != nil {
		fmt.Fprintf(stderr, "n2a: không chạy được %s: %v\n", app, err)
		return exitMissing
	}
	err := cmd.Wait()
	var ee *exec.ExitError
	if errors.As(err, &ee) {
		return ee.ExitCode()
	}
	if err != nil {
		fmt.Fprintf(stderr, "n2a: lỗi khi chờ tiến trình con: %v\n", err)
		return exitMissing
	}
	return 0
}

func main() {
	self, err := os.Executable()
	if err != nil {
		fmt.Fprintf(os.Stderr, "n2a: không xác định được vị trí launcher: %v\n", err)
		os.Exit(exitMissing)
	}
	if resolved, err := filepath.EvalSymlinks(self); err == nil {
		self = resolved
	}
	// self = <cài đặt>\bin\n2a.exe
	os.Exit(run(filepath.Dir(filepath.Dir(self)), os.Args[1:], os.Stdin, os.Stdout, os.Stderr))
}
