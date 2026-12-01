//go:build !windows

package main

import "os/exec"

func hideWindow(*exec.Cmd) {}

func killTree(*exec.Cmd) {}
