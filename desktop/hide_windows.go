package main

import (
	"os/exec"
	"strconv"
	"syscall"
)

// hideWindow keeps wsl.exe from flashing a console window.
func hideWindow(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000} // CREATE_NO_WINDOW
}

// killTree has cancelling cmd end the processes it started too: System32's
// wsl.exe hands the work to WSL's own wsl.exe, a child the plain kill misses.
func killTree(cmd *exec.Cmd) {
	cmd.Cancel = func() error {
		kill := exec.Command("taskkill.exe", "/T", "/F", "/PID", strconv.Itoa(cmd.Process.Pid))
		hideWindow(kill)
		if kill.Run() != nil {
			return cmd.Process.Kill()
		}
		return nil
	}
}
