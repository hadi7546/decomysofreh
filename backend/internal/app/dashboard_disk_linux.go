package app

import "syscall"

func dashboardDiskUsed(path string) *int {
	var stat syscall.Statfs_t
	if syscall.Statfs(path, &stat) != nil || stat.Blocks == 0 {
		return nil
	}
	used := int(100*(1-float64(stat.Bavail)/float64(stat.Blocks)) + 0.5)
	return &used
}
