package main

import (
	"bytes"
	"context"
	"errors"
	"os"
	"os/exec"
	"runtime"
	"strings"
	"sync"
	"time"
	"unicode/utf16"
)

// On Windows the house lives in WSL. A cold WSL takes a while to boot, so
// startHouse wakes it first with a wait of its own, and says in plain words
// when it can't: not installed, no Linux in it yet, a feature it needs off.

// waking is how long WSL gets to boot.
const waking = 2 * time.Minute

// wslCommand is wsl.exe with no console window, telling its own messages in
// UTF-8 rather than UTF-16. Cancelling it ends the whole tree, and Run gives
// up on output pipes a stray child still holds soon after.
func wslCommand(ctx context.Context, args ...string) *exec.Cmd {
	cmd := exec.CommandContext(ctx, "wsl.exe", args...)
	cmd.Env = append(os.Environ(), "WSL_UTF8=1")
	cmd.WaitDelay = 5 * time.Second
	hideWindow(cmd)
	killTree(cmd)
	return cmd
}

// wake is the wake in flight, which quitting, or switching servers, cancels
// and waits out.
var wake struct {
	sync.Mutex
	cancel context.CancelFunc
	done   chan struct{}
	quit   bool
}

// stopWaking stops the wake in flight and any after it; true when there was
// one.
func stopWaking() bool {
	wake.Lock()
	cancel, done := wake.cancel, wake.done
	wake.quit = true
	wake.Unlock()
	if cancel != nil {
		cancel()
		<-done
	}
	return cancel != nil
}

func resumeWaking() {
	wake.Lock()
	wake.quit = false
	wake.Unlock()
}

// wakeWSL boots WSL's default Linux, or says why it couldn't. Elsewhere it
// does nothing.
func wakeWSL() error {
	if runtime.GOOS != "windows" {
		return nil
	}
	if _, err := exec.LookPath("wsl.exe"); err != nil {
		return errors.New(wslNotInstalled)
	}
	ctx, cancel := context.WithTimeout(context.Background(), waking)
	done := make(chan struct{})
	wake.Lock()
	if wake.quit {
		wake.Unlock()
		cancel()
		return errors.New("Stopped waking WSL.")
	}
	wake.cancel, wake.done = cancel, done
	wake.Unlock()
	defer func() {
		wake.Lock()
		wake.cancel, wake.done = nil, nil
		wake.Unlock()
		cancel()
		close(done)
	}()
	cmd := wslCommand(ctx, "-e", "sh", "-c", ":")
	var out bytes.Buffer
	cmd.Stdout, cmd.Stderr = &out, &out
	err := cmd.Run()
	if err == nil {
		return nil
	}
	if errors.Is(ctx.Err(), context.Canceled) {
		return errors.New("Stopped waking WSL.")
	}
	if ctx.Err() != nil {
		return errors.New("WSL didn't start within " + waking.String() + ". Open Ubuntu (or your WSL terminal) from the Start menu to see why; once it's up, Try again.")
	}
	return errors.New(explainWSL(decodeWSL(out.Bytes()), err))
}

const wslNotInstalled = "arbe runs inside WSL on Windows, and WSL isn't installed. Open PowerShell as administrator, run: wsl --install --no-distribution\nRestart Windows, then Try again."

// wslProblem is what a failed wsl.exe said, in words a person can act on, or
// "" when it isn't one WSL is known to say. Its error codes are the same in
// every language; the English phrases catch older versions without them.
func wslProblem(said string) string {
	s := strings.ToLower(said)
	has := func(words ...string) bool {
		for _, w := range words {
			if strings.Contains(s, strings.ToLower(w)) {
				return true
			}
		}
		return false
	}
	switch {
	case has("WSL_E_DEFAULT_DISTRO_NOT_FOUND", "WSL_E_DISTRO_NOT_FOUND", "no installed distributions"):
		return "WSL has no Linux in it yet. Open PowerShell, run: wsl --install -d Ubuntu\nSet up your user there, then Try again."
	case has("WSL_E_WSL_OPTIONAL_COMPONENT_REQUIRED", "0x8007019e", "Subsystem for Linux is not installed", "Subsystem for Linux has not been enabled"):
		return wslNotInstalled
	case has("WSL_E_VIRTUAL_MACHINE_PLATFORM_REQUIRED"):
		return "WSL needs the Virtual Machine Platform feature, and it's off. Open PowerShell as administrator, run: wsl --install --no-distribution\nRestart Windows, then Try again."
	case has("0x80370102", "HCS_E_HYPERV_NOT_INSTALLED"):
		return "WSL can't start: a Windows feature it needs isn't available. Check that Task Manager, Performance, CPU says Virtualization: Enabled (if not, turn it on in your PC's firmware settings), and that Virtual Machine Platform is on in Windows Features. Restart, then Try again."
	}
	return ""
}

// explainWSL is wslProblem, or for anything else a plain first line with
// what WSL said below it.
func explainWSL(said string, err error) string {
	if problem := wslProblem(said); problem != "" {
		return problem
	}
	detail := strings.TrimSpace(said)
	if detail == "" {
		detail = err.Error()
	}
	return "WSL didn't start. Open Ubuntu (or your WSL terminal) from the Start menu; once it's up, Try again.\n\n" + detail
}

// decodeWSL reads wsl.exe's output, which older versions write in UTF-16
// whatever WSL_UTF8 says; Linux's own output comes through as UTF-8.
func decodeWSL(b []byte) string {
	if len(b) >= 2 && len(b)%2 == 0 && (bytes.HasPrefix(b, []byte{0xff, 0xfe}) || looksUTF16(b)) {
		b = bytes.TrimPrefix(b, []byte{0xff, 0xfe})
		units := make([]uint16, len(b)/2)
		for i := range units {
			units[i] = uint16(b[2*i]) | uint16(b[2*i+1])<<8
		}
		return string(utf16.Decode(units))
	}
	return string(b)
}

// looksUTF16 is whether most odd bytes are zero, as ASCII in UTF-16LE is.
func looksUTF16(b []byte) bool {
	zeros := 0
	for i := 1; i < len(b); i += 2 {
		if b[i] == 0 {
			zeros++
		}
	}
	return zeros*2 > len(b)/2
}
