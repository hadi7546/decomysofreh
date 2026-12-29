//go:build !linux

package app

func dashboardDiskUsed(string) *int { return nil }
