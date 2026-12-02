//go:build !windows

package main

import (
	"context"
	"os/exec"
	"runtime"
	"strings"
	"time"
)

// trayShows is whether the tray icon can be seen. macOS always shows it, and
// the Dock's icon brings the window back anyway. On Linux, AppIndicator shows
// it only through a StatusNotifierWatcher, which GNOME without its extension
// lacks; without one, or with neither gdbus nor dbus-send to ask, it counts
// as unseen.
func trayShows() bool {
	if runtime.GOOS == "darwin" {
		return true
	}
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	const watcher = "org.kde.StatusNotifierWatcher"
	out, err := exec.CommandContext(ctx, "gdbus", "call", "--session", "--dest", "org.freedesktop.DBus",
		"--object-path", "/org/freedesktop/DBus", "--method", "org.freedesktop.DBus.NameHasOwner", watcher).Output()
	if err != nil {
		out, err = exec.CommandContext(ctx, "dbus-send", "--session", "--print-reply", "--dest=org.freedesktop.DBus",
			"/org/freedesktop/DBus", "org.freedesktop.DBus.NameHasOwner", "string:"+watcher).Output()
	}
	return err == nil && strings.Contains(string(out), "true")
}
