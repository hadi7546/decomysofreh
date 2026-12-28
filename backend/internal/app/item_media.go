package app

import (
	"encoding/json"
	"log"
	"os"
	"path/filepath"
)

// Track sealed uploads until the item owns them. Register the local path
// before writing so even a partial write can be removed on failure.
type pendingItemMedia []storedObject

func (pending *pendingItemMedia) store(dir, s3Prefix string, data []byte, metadata any) (*string, *string, error) {
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return nil, nil, err
	}
	name := newHex(16)
	obj := storedObject{Local: filepath.Join(dir, name)}
	*pending = append(*pending, obj)
	if err := os.WriteFile(obj.Local, data, 0o644); err != nil {
		return nil, nil, err
	}
	if s3Prefix != "" && s3Enabled() {
		key := s3Prefix + name
		if putS3Object(key, data, "application/octet-stream") {
			(*pending)[len(*pending)-1].Key = key
		} else {
			log.Printf("[s3] attachment upload failed, keeping local copy")
		}
	}
	encoded, _ := json.Marshal(metadata)
	enc := string(encoded)
	return &name, &enc, nil
}

func (pending *pendingItemMedia) cleanup() {
	for _, obj := range *pending {
		_ = os.Remove(obj.Local)
		if obj.Key != "" {
			_ = deleteS3Object(obj.Key)
		}
	}
}
