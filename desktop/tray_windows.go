package main

import (
	"syscall"
	"unsafe"
)

var findWindow = syscall.NewLazyDLL("user32.dll").NewProc("FindWindowW")

// trayShows is whether the taskbar, which holds the tray icon, is there: with
// Explorer down the icon has nowhere to show, and MyGo doesn't say so.
func trayShows() bool {
	name, _ := syscall.UTF16PtrFromString("Shell_TrayWnd")
	found, _, _ := findWindow.Call(uintptr(unsafe.Pointer(name)), 0)
	return found != 0
}
