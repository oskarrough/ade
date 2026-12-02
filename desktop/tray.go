package main

import (
	"context"
	"log"
	"net"
	"net/url"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/egoist/mygo"
)

// The tray icon keeps arbe desktop running with its window closed, so
// notifications still arrive, and shows the house this app started: Open
// arbe, Stop arbe or Start arbe, and Quit, which leaves the house running.
// When the icon can't be seen (no tray library, no panel to show it, Windows
// without its taskbar), closing the window quits the app, as before.

var (
	tray *mygo.Tray
	// quitting is a quit or relaunch under way, whose window closes for
	// real; OnBeforeQuit and OnClose run on the main thread.
	quitting bool
	// stoppedByHand is a house stopped from the tray: the app doesn't start
	// it again until you ask, with Start arbe or Try again.
	stoppedByHand atomic.Bool
	// startAsked is Start arbe from the tray, which starts the house even
	// with Start arbe when it's down turned off.
	startAsked atomic.Bool
	trayItems  struct{ start, stop *mygo.MenuItem }
)

const stoppedNote = "You stopped arbe. Start it again from the tray icon's menu, or Try again."

func makeTray() {
	trayItems.stop = &mygo.MenuItem{Label: "Stop arbe", Hidden: true, Click: func(*mygo.MenuItem, *mygo.Window) { go stopHouse() }}
	trayItems.start = &mygo.MenuItem{Label: "Start arbe", Hidden: true, Click: func(*mygo.MenuItem, *mygo.Window) { startFromTray() }}
	var err error
	tray, err = mygo.NewTray(mygo.TrayOptions{
		ID:      "arbe",
		Icon:    updateIcon,
		ToolTip: "Arbe",
		Menu: mygo.NewMenu([]*mygo.MenuItem{
			{Label: "Open arbe", Click: func(*mygo.MenuItem, *mygo.Window) { showWindow() }},
			mygo.Separator(),
			trayItems.stop,
			trayItems.start,
			mygo.Separator(),
			{Label: "Quit Arbe", Click: func(*mygo.MenuItem, *mygo.Window) { mygo.App.Quit() }},
		}),
	})
	if err != nil {
		log.Println("tray:", err)
		tray = nil
		return
	}
	// A click opens the window, a double-click too, and the menu waits for a
	// right-click, as on Windows; on Linux, a panel's activation, which
	// GNOME sends on a double-click and KDE on a click. A menu bar item on
	// macOS opens its menu on a click, where Open arbe and the Dock's icon
	// bring the window back.
	if runtime.GOOS != "darwin" {
		tray.OnClick(showWindow)
	}
	go watchHouse()
}

// showWindow brings the window back from the tray, or from behind others.
func showWindow() {
	if win == nil {
		return
	}
	win.Show()
	win.Restore()
	win.Focus()
}

var houseSeen struct {
	sync.Mutex
	listening, ours bool
}

// listening is whether anything takes a connection on the server's port.
func listening() bool {
	u, err := url.Parse(origin)
	if err != nil {
		return false
	}
	conn, err := net.DialTimeout("tcp", net.JoinHostPort(u.Hostname(), port(origin)), time.Second)
	if err != nil {
		return false
	}
	conn.Close()
	return true
}

// watchHouse keeps the tray's Stop and Start right. MyGo says nothing when
// the tray's menu opens, so every 10 seconds it checks whether anything
// listens on the house's port, a bare connection with no request, and asks
// house.sh whether that's the house this app started only when it starts
// listening, so a stopped house never wakes WSL.
func watchHouse() {
	for {
		trayState(false)
		time.Sleep(10 * time.Second)
	}
}

// trayState shows Stop arbe for the house this app started on the window's
// server's port, Start arbe while nothing listens there, and neither for a
// server elsewhere or an arbe started some other way. fresh asks house.sh
// again, after a start or stop.
func trayState(fresh bool) {
	if tray == nil || !local(origin) {
		setTrayItems(false, false)
		return
	}
	found := listening()
	houseSeen.Lock()
	came := found && (!houseSeen.listening || fresh)
	houseSeen.listening = found
	ours := houseSeen.ours
	houseSeen.Unlock()
	if came {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		out, err := runHouse(ctx, "status", loadHouse())
		cancel()
		ours = err == nil && strings.HasSuffix(out, "running")
		houseSeen.Lock()
		houseSeen.ours = ours
		houseSeen.Unlock()
	}
	setTrayItems(found && ours, !found)
}

func setTrayItems(stop, start bool) {
	if trayItems.stop == nil {
		return
	}
	trayItems.stop.SetVisible(stop)
	trayItems.start.SetVisible(start)
}

// stopHouse stops the house this app started, as kill -TERM on its pid file
// does, and keeps the app from starting it again until you ask.
func stopHouse() {
	stoppedByHand.Store(true)
	houseMu.Lock()
	ctx, cancel := context.WithTimeout(context.Background(), 40*time.Second)
	_, err := runHouse(ctx, "stop", loadHouse())
	cancel()
	houseMu.Unlock()
	if err != nil {
		stoppedByHand.Store(false)
		trayState(true)
		mygo.RunOnMain(func() {
			_, _ = mygo.Dialog.Message(mygo.MessageOptions{
				Parent:  win,
				Title:   "Arbe",
				Message: "Couldn't stop arbe",
				Detail:  err.Error(),
			})
		})
		return
	}
	boot.Lock()
	boot.starting, boot.installing = false, false
	boot.Unlock()
	boot.fail(stoppedNote, true)
	trayState(true)
	// The window shows that arbe is stopped, rather than arbe's page waiting
	// for a server that won't come back.
	mygo.RunOnMain(func() {
		if page := win.Page().URL(); sameOrigin(page) && !switching.Load() {
			go waitForServer(page)
		}
	})
}

// startFromTray starts the house again: through the starting page's Try
// again when it waits, else at once.
func startFromTray() {
	stoppedByHand.Store(false)
	startAsked.Store(true)
	setTrayItems(false, false)
	waiting.Lock()
	on := waiting.on
	waiting.Unlock()
	go func() {
		if on {
			Desktop{}.TryNow()
		} else {
			startHouse()
		}
		time.Sleep(2 * time.Second)
		trayState(true)
	}()
}

// closeToTray hides the window rather than closing it, while there's a tray
// to bring it back from; a quit closes it.
func closeToTray(e *mygo.CloseEvent) {
	if tray == nil || quitting || !trayShows() {
		return
	}
	e.PreventDefault()
	focused.Store(false)
	win.Hide()
}
