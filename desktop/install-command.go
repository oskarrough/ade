package main

import (
	"bytes"
	_ "embed"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"slices"
)

//go:embed arbe-command.sh
var arbeCommand []byte

// Only the desktop release workflow sets this, not go run or a local mygo build.
var installCommandRelease string

func installCommand(terminal bool) (string, error) {
	if installCommandRelease != "1" || (runtime.GOOS != "linux" && runtime.GOOS != "darwin") || os.Geteuid() == 0 {
		return "", nil
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	if !filepath.IsAbs(home) {
		return "", fmt.Errorf("install the arbe command: home is not an absolute path: %q", home)
	}
	homeBin := filepath.Join(home, ".local", "bin")
	bins := []string{homeBin}
	if runtime.GOOS == "darwin" {
		bins = []string{"/usr/local/bin", "/opt/homebrew/bin", homeBin}
		if slices.Contains(filepath.SplitList(os.Getenv("PATH")), bins[1]) {
			bins[0], bins[1] = bins[1], bins[0]
		}
	}
	for _, bin := range bins {
		dest := filepath.Join(bin, "arbe")
		if _, err := os.Lstat(dest); err == nil {
			return existingCommand(dest, terminal), nil
		}
	}
	if found, _ := exec.LookPath("arbe"); found != "" {
		if terminal {
			fmt.Printf("Found %s on PATH. Left it alone.\n", found)
		}
		return "", nil
	}
	for _, bin := range bins {
		if bin == homeBin {
			if err := os.MkdirAll(bin, 0o755); err != nil {
				return "", err
			}
		}
		dest := filepath.Join(bin, "arbe")
		err := writeCommand(dest)
		if errors.Is(err, os.ErrExist) {
			return existingCommand(dest, terminal), nil
		}
		if bin != homeBin && err != nil {
			continue
		}
		if err != nil {
			return "", err
		}
		if terminal {
			fmt.Printf("Installed the arbe command at %s.\n", dest)
			printCommandPathHint(dest)
		}
		return dest, nil
	}
	return "", nil
}

func existingCommand(path string, terminal bool) string {
	info, err := os.Lstat(path)
	_, cannotRun := exec.LookPath(path)
	if terminal {
		fmt.Printf("Found %s. Left it alone.\n", path)
		if cannotRun == nil {
			printCommandPathHint(path)
		}
	}
	if err == nil && cannotRun == nil && info.Mode().IsRegular() && info.Size() == int64(len(arbeCommand)) {
		if content, err := os.ReadFile(path); err == nil && bytes.Equal(content, arbeCommand) {
			return path
		}
	}
	return ""
}

func printCommandPathHint(path string) {
	if _, err := exec.LookPath("arbe"); err == nil {
		return
	}
	dir := filepath.Dir(path)
	if home, _ := os.UserHomeDir(); dir == filepath.Join(home, ".local", "bin") {
		dir = "$HOME/.local/bin"
	}
	fmt.Printf("To use it in this shell: export PATH=\"%s:$PATH\"\n", dir)
}

func writeCommand(dest string) error {
	file, err := os.CreateTemp(filepath.Dir(dest), ".arbe-*")
	if err != nil {
		return err
	}
	defer os.Remove(file.Name())
	_, err = file.Write(arbeCommand)
	if err == nil {
		err = file.Chmod(0o755)
	}
	if closeErr := file.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return err
	}
	// Link the finished file without replacing anything, even if it appeared after Lstat.
	return os.Link(file.Name(), dest)
}
