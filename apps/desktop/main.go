// arbe desktop: ade in its own window. One window around an ade server's URL
// that remembers where it was, sends other sites to the browser, waits with a
// page of its own while the server is down, turns threads that finish or ask
// you something into the system's notifications, and updates itself.
//
//	go run . -url http://localhost:3000
//
// The URL is kept in the app's data folder, so later starts need no flag.
package main

import (
	"context"
	"embed"
	"encoding/json"
	"flag"
	"fmt"
	"io/fs"
	"log"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/egoist/mygo"
	"github.com/egoist/mygo/plugins/updater"
)

//go:embed preload.js
var preload string

var (
	win     *mygo.Window
	origin  string // the ade server, as scheme://host:port
	focused atomic.Bool
)

type settings struct {
	URL   string `json:"url"`             // the server
	Last  string `json:"last"`            // the page the window showed when it closed
	Theme string `json:"theme,omitempty"` // the theme pinned in ade, for the starting page
}

func settingsPath() string {
	dir, err := mygo.App.Path(mygo.PathUserData)
	if err != nil {
		return ""
	}
	return filepath.Join(dir, "settings.json")
}

func saveSettings(s settings) {
	data, _ := json.Marshal(s)
	_ = os.WriteFile(settingsPath(), data, 0o600)
}

func loadSettings() (s settings) {
	if data, err := os.ReadFile(settingsPath()); err == nil {
		_ = json.Unmarshal(data, &s)
	}
	return s
}

// startURL is the -url flag, else the page the last run closed on, else
// localhost:3000.
func startURL(flagged string) string {
	if flagged != "" {
		s := loadSettings()
		s.URL, s.Last = flagged, ""
		saveSettings(s)
		return flagged
	}
	if saved := loadSettings(); saved.Last != "" {
		return saved.Last
	} else if saved.URL != "" {
		return saved.URL
	}
	return "http://localhost:3000"
}

func originOf(raw string) (string, bool) {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return "", false
	}
	return u.Scheme + "://" + u.Host, true
}

func sameOrigin(raw string) bool {
	found, ok := originOf(raw)
	return ok && found == origin
}

// Desktop is what the ade page, and the starting page, may call.
type Desktop struct{}

// Notify shows a notification about a thread, unless the window has the
// focus: then you are looking at it already.
func (Desktop) Notify(thread int, title, body string) error {
	if focused.Load() || !mygo.NotificationsSupported() {
		return nil
	}
	return mygo.NewNotification(mygo.NotificationOptions{
		ID:    fmt.Sprint(thread),
		Title: title,
		Body:  body,
		Group: "threads",
	}).Show()
}

// WriteText and ReadText stand in for navigator.clipboard on plain http over
// Tailscale, where the page isn't a secure context and the browser hides it.
func (Desktop) WriteText(text string) { mygo.Clipboard.WriteText(text) }
func (Desktop) ReadText() string      { return mygo.Clipboard.ReadText() }

// Version is this app's version, for the page to show.
func (Desktop) Version() string { return mygo.App.Version() }

// shellUpdate tells the page the newer version of this app the last check
// found, "" for none, for its Update button.
var shellUpdate = mygo.NewEvent[string]("shell-update")

// ShellUpdate is the newer version of this app the last check found, or "".
func (Desktop) ShellUpdate() string { return updater.AvailableVersion() }

// InstallUpdate opens the update window, which offers the newer version, or
// relaunches into one already downloaded. The updater has no way to check
// without that window but to install without asking, so the window stays.
func (Desktop) InstallUpdate() { updater.CheckForUpdates() }

// Menu shows labels as the system's context menu at the pointer, an empty one
// as a separator, and answers the index of the item picked, or -1.
func (Desktop) Menu(ctx context.Context, labels []string) int {
	picked := make(chan int, 1)
	items := make([]*mygo.MenuItem, len(labels))
	for i, label := range labels {
		if label == "" {
			items[i] = mygo.Separator()
			continue
		}
		items[i] = &mygo.MenuItem{Label: label, Click: func(*mygo.MenuItem, *mygo.Window) { picked <- i }}
	}
	mygo.NewMenu(items).Popup(mygo.CallerWindow(ctx))
	// A click may be delivered just after the menu closes, as on Windows
	select {
	case i := <-picked:
		return i
	case <-time.After(300 * time.Millisecond):
		return -1
	}
}

// SetServer points the app at another ade server and starts it again there,
// so the new server's page is the one trusted.
func (Desktop) SetServer(raw string) error {
	found, ok := originOf(raw)
	if !ok {
		return fmt.Errorf("%q is not an http or https address", raw)
	}
	s := loadSettings()
	s.URL, s.Last = found, ""
	saveSettings(s)
	mygo.App.Relaunch()
	return nil
}

// The starting page: in front of ade while it comes up, with the step it's
// on, until your threads load; the error page once something went wrong. It
// asks how far along things are twice a second.
var tryNow = make(chan struct{}, 1)

// TryNow checks the server at once, and starts the house again if it stopped.
func (Desktop) TryNow() {
	select {
	case tryNow <- struct{}{}:
	default:
	}
}

var waiting struct {
	sync.Mutex
	on     bool
	target string
}

func reachable() bool {
	client := http.Client{Timeout: 3 * time.Second}
	resp, err := client.Get(origin + "/api/server")
	if err != nil {
		return false
	}
	resp.Body.Close()
	return resp.StatusCode < 500
}

// ready is whether it's safe to go into ade: the threads list answers with
// the owner key; a server elsewhere, with no key, once it answers at all.
// The page itself then says when it has drawn.
func ready(wait time.Duration) bool {
	client := http.Client{Timeout: wait}
	req, err := http.NewRequest("GET", origin+"/api/threads", nil)
	if err != nil {
		return false
	}
	if houseKey != "" {
		req.Header.Set("Authorization", "Bearer "+houseKey)
	}
	resp, err := client.Do(req)
	if err != nil {
		return false
	}
	resp.Body.Close()
	if houseKey != "" {
		return resp.StatusCode == http.StatusOK
	}
	return resp.StatusCode < 500
}

//go:embed starting
var startingFiles embed.FS

// startingURL is the starting page, in the theme you last pinned in ade.
func startingURL() string {
	return "/starting.html?theme=" + url.QueryEscape(loadSettings().Theme)
}

// background is the window's colour behind the page: the pinned theme's, or
// the system's light or dark.
func background(theme string) string {
	switch theme {
	case "light":
		return "#ffffff"
	case "dark":
		return "#121212"
	}
	return "light-dark(#ffffff, #121212)"
}

// Theme is the theme pinned in ade, "" for the system's, which the ade page
// tells the app so the starting page wears it while ade is down.
func (Desktop) Theme(theme string) {
	if theme != "light" && theme != "dark" {
		theme = ""
	}
	if s := loadSettings(); s.Theme != theme {
		s.Theme = theme
		saveSettings(s)
	}
	if win != nil {
		_ = win.SetBackgroundColor(background(theme))
	}
}

// The window stays hidden for a quick start's first moments, so a warm start
// goes straight to ade; then it shows "Starting ade", only for a house on
// this machine, and once that's on screen it stays at least a moment, so it
// never blinks. An error shows at once.
const (
	quiet = 400 * time.Millisecond
	least = 600 * time.Millisecond
)

var screen struct {
	sync.Mutex
	shown    bool
	covering bool        // the starting page, or its cover over ade, is what the window shows
	since    time.Time   // when that came on screen
	timer    *time.Timer // the one reveal still to come
	drawn    chan struct{}
}

// reveal shows the window now, if it isn't on screen yet.
func reveal() {
	screen.Lock()
	defer screen.Unlock()
	if screen.timer != nil {
		screen.timer.Stop()
		screen.timer = nil
	}
	if screen.shown || win == nil {
		return
	}
	screen.shown = true
	if screen.covering {
		screen.since = time.Now()
	}
	win.Show()
}

// revealAfter shows the window once the quick-start grace is over, unless
// it's on screen or about to be.
func revealAfter(grace time.Duration) {
	screen.Lock()
	defer screen.Unlock()
	if !screen.shown && screen.timer == nil {
		screen.timer = time.AfterFunc(grace, reveal)
	}
}

// Drawn is the ade page saying it has drawn your threads under the cover;
// it answers how many milliseconds the cover should stay, so it doesn't blink.
func (Desktop) Drawn() int {
	screen.Lock()
	defer screen.Unlock()
	if screen.drawn != nil {
		close(screen.drawn)
		screen.drawn = nil
	}
	if !screen.covering {
		return 0
	}
	screen.covering = false
	if !screen.shown {
		// Uncovered before anyone saw it: the page asks Show next, and this
		// shows it should that never come
		if screen.timer != nil {
			screen.timer.Stop()
		}
		screen.timer = time.AfterFunc(time.Second, reveal)
		return 0
	}
	return int(max(0, least-time.Since(screen.since)).Milliseconds())
}

// Show is the ade page, uncovered, asking to be shown.
func (Desktop) Show() { reveal() }

// Threads that don't load this long after ade answers turn the page into the
// error page. Before ade answers, a first start after an update can convert
// your data for a while, and a first start ever installs ade and its tools,
// so that wait is longer.
const (
	stuck      = 30 * time.Second
	unanswered = 5 * time.Minute
	installing = 15 * time.Minute
)

// waitForServer shows the starting page and goes into ade once it answers
// and its page has drawn your threads, starting the house on this machine if
// nothing answers.
func waitForServer(target string) {
	waiting.Lock()
	waiting.target = target
	if waiting.on {
		waiting.Unlock()
		return
	}
	waiting.on = true
	waiting.Unlock()

	home := local(origin)
	screen.Lock()
	screen.covering = true
	screen.since = time.Now()
	screen.Unlock()
	if home {
		revealAfter(quiet)
	}
	boot.Lock()
	boot.step, boot.failed, boot.note, boot.installing, boot.starting = "", false, "", false, false
	boot.Unlock()
	mygo.RunOnMain(func() { _ = win.Page().LoadURL(startingURL()) })

	if home && runtime.GOOS == "windows" {
		boot.set("Waking WSL")
	}
	if home && houseKey == "" {
		ownerKey()
	}
	for {
		if untilReady(home) {
			// A house started just now wrote its owner key on the way up
			ownerKey()
		}
		if !home {
			revealAfter(quiet)
		}
		drawn := make(chan struct{})
		screen.Lock()
		screen.covering, screen.drawn = true, drawn
		screen.Unlock()
		waiting.Lock()
		target = waiting.target
		waiting.Unlock()
		mygo.RunOnMain(func() { _ = win.Page().LoadURL(covered(target)) })
		select {
		case <-drawn:
			waiting.Lock()
			waiting.on = false
			waiting.Unlock()
			return
		case <-time.After(stuck):
		}
		// ade answered, but its page didn't draw: back to the error page
		screen.Lock()
		screen.drawn = nil
		screen.since = time.Now()
		screen.Unlock()
		mygo.RunOnMain(func() { _ = win.Page().LoadURL(startingURL()) })
		boot.fail("ade answers at " + origin + " but its page hasn't shown your threads in " + stuck.String() + ".")
		<-tryNow
		boot.Lock()
		boot.failed = false
		boot.Unlock()
		boot.tell()
	}
}

// covered is target with the ask for the cover, which the preload takes off.
func covered(target string) string {
	u, err := url.Parse(target)
	if err != nil {
		return target
	}
	if u.RawQuery != "" {
		u.RawQuery += "&"
	}
	u.RawQuery += "arbe-cover"
	return u.String()
}

// untilReady waits until ready, saying on the starting page what it waits
// for, and turning it into the error page when something went wrong: the
// house stopped, ade hasn't come up in a long while, it answers but not with
// your threads, or a server elsewhere doesn't answer.
func untilReady(home bool) (waited bool) {
	// A server elsewhere that doesn't answer soon gets the error page soon,
	// rather than a window that stays hidden
	first := 5 * time.Second
	if !home {
		first = 2 * time.Second
	}
	if ready(first) {
		return false
	}
	switch {
	case !home:
		boot.fail("")
	case !reachable():
		boot.set("Starting the server")
		startHouse()
	}
	began := time.Now()
	var answered time.Time
	for checks := 1; !ready(5 * time.Second); checks++ {
		if reachable() {
			if answered.IsZero() {
				answered = time.Now()
			}
			boot.set("Loading your threads")
			if time.Since(answered) > stuck {
				boot.fail("ade answers at " + origin + " but hasn't loaded your threads in " + stuck.String() + ". The house log may say why: " + houseLog + "\n" + lastLines(8))
			}
		} else {
			answered = time.Time{}
			boot.set("Starting the server")
			boot.Lock()
			limit := unanswered
			if boot.installing {
				limit = installing
			}
			boot.Unlock()
			if home && time.Since(began) > limit {
				boot.fail("ade hasn't answered at " + origin + " in " + limit.String() + ". The house log may say why: " + houseLog + "\n" + lastLines(8))
			}
		}
		select {
		case <-time.After(time.Second):
		case <-tryNow:
			failed := boot.failing()
			// Stopped, it starts again; slow, it gets another while
			if failed && home && !reachable() {
				began = time.Now()
				startHouse()
			} else if failed {
				boot.Lock()
				boot.failed = false
				boot.Unlock()
				boot.tell()
				began, answered = time.Now(), time.Time{}
			}
		}
		if checks%5 == 0 && houseStopped() {
			answered = time.Time{}
		}
	}
	return true
}

func main() {
	flagHouse := flag.String("house", "", `start ade in this folder when it's down, e.g. ~/sites/ade ("off" never does)`)
	flagHouseCommand := flag.String("house-command", "", `with -house, the command that starts it (default "ade")`)
	flagURL := flag.String("url", "", "the ade server, e.g. http://localhost:3000 or http://box.tailnet.ts.net:3000")
	flag.Parse()

	if !mygo.App.RequestSingleInstanceLock() {
		return
	}
	mygo.Bind(Desktop{})
	// The starting page, its fonts and ade's styles, which it can't load from
	// ade while ade is down
	files, _ := fs.Sub(startingFiles, "starting")
	mygo.SetFrontend(files)
	// Checks 10 seconds after launch and every hour after, showing the update
	// window when a new version is out.
	mygo.Use(updater.New(updater.Options{Interval: time.Hour}))

	mygo.App.WhenReady(func() {
		updater.OnChange(func() {
			if win != nil {
				_ = shellUpdate.Emit(win, updater.AvailableVersion())
			}
		})
		if *flagHouse != "" {
			h := loadHouse()
			on := *flagHouse != "off"
			h.Start = &on
			if on {
				h.Dir, h.Command = *flagHouse, *flagHouseCommand
			}
			saveHouse(h)
		}
		// Alt, or F10, opens it in the window's corner
		mygo.App.SetMenu(houseMenu())
		findLog()
		go func() {
			time.Sleep(10 * time.Second)
			updateHouse()
		}()
		start := startURL(*flagURL)
		found, ok := originOf(start)
		if !ok {
			start, found = "http://localhost:3000", "http://localhost:3000"
		}
		origin = found

		win = mygo.NewWindow(mygo.WindowOptions{
			Title:           "arbe desktop",
			Width:           1280,
			Height:          860,
			MinWidth:        360,
			MinHeight:       400,
			StateKey:        "main",
			BackgroundColor: background(loadSettings().Theme),
			TitleBarStyle:   mygo.TitleBarHidden,
			TitleBarHeight:  48,
			// Centered in the page's 48px top row, as Windows' and Linux's are
			TrafficLightPosition: &mygo.Point{X: 18, Y: 17},
			Hidden:               true,
			Page: mygo.PageOptions{
				// The ade server is ours: its page may call Desktop and gets
				// notifications and the clipboard without asking.
				TrustedOrigins: []string{origin},
				PreloadScript:  preload,
			},
		})
		win.OnFocus(func() { focused.Store(true); mygo.ClearNotifications() })
		win.OnBlur(func() { focused.Store(false) })
		// Open where you left off next time, as a browser tab would.
		win.OnClose(func(*mygo.CloseEvent) {
			if last := win.Page().URL(); sameOrigin(last) {
				s := loadSettings()
				s.URL, s.Last = origin, last
				saveSettings(s)
			}
		})

		page := win.Page()
		go waitForServer(start)
		// The window keeps its own name rather than the page's "ade".
		page.OnPageTitleUpdated(func(e *mygo.TitleEvent) { e.PreventDefault() })
		// A server that doesn't answer gets the starting page, not the
		// webview's bare error; one that answers had some other failure.
		page.OnDidFailLoad(func(e *mygo.LoadError) {
			if !sameOrigin(e.URL) {
				return
			}
			go func() {
				if !reachable() {
					waitForServer(e.URL)
				}
			}()
		})
		// target=_blank and window.open: ade's own pages stay in the window,
		// everything else goes to the browser.
		page.SetWindowOpenHandler(func(req mygo.WindowOpenRequest) *mygo.WindowOptions {
			if sameOrigin(req.URL) {
				_ = page.LoadURL(req.URL)
			} else if req.UserInitiated {
				go mygo.Shell.OpenExternal(req.URL)
			}
			return nil
		})
		// A plain link to another site goes to the browser too.
		page.OnWillNavigate(func(e *mygo.NavigateEvent) {
			if sameOrigin(e.URL) || !e.UserInitiated {
				return
			}
			if u, err := url.Parse(e.URL); err == nil && (u.Scheme == "http" || u.Scheme == "https" || u.Scheme == "mailto") {
				e.PreventDefault()
				go mygo.Shell.OpenExternal(e.URL)
			}
		})
	})

	mygo.App.OnNotificationClick(func(id string) {
		if win == nil {
			return
		}
		win.Restore()
		win.Focus()
		_ = win.Page().LoadURL(origin + "/?thread=" + id)
	})
	mygo.App.OnSecondInstance(func(args []string, dir string) {
		if win != nil {
			win.Restore()
			win.Focus()
		}
	})

	if err := mygo.App.Run(); err != nil {
		log.Fatal(err)
	}
}
