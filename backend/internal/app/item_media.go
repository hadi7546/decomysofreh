package app

import (
	"encoding/json"
	"log"
	"net/http"
	"os"
	"path/filepath"
)

func validateItemPicture(w http.ResponseWriter, allowed bool, file *formFile, metadata any) *FileEnc {
	if !allowed {
		bad(w, "روی این سفره نمی‌شه عکس ضمیمه کرد.", 400)
		return nil
	}
	meta, ok := isFileEnc(metadata)
	if file == nil || !ok {
		bad(w, "عکس رمزنگاری نشده. صفحه رو دوباره باز کن.", 400)
		return nil
	}
	if len(file.data) == 0 || len(file.data) > maxPicSealed {
		bad(w, "عکس باید کمتر از ۱ مگابایت باشه.", 413)
		return nil
	}
	return &meta
}

func validateItemAudio(w http.ResponseWriter, sealed bool, audio *formFile, metadata any) *AudioEnc {
	if !sealed {
		bad(w, "روی این سفره نمی‌شه صدا ضبط کرد.", 400)
		return nil
	}
	if !audioEnabled() {
		bad(w, "ضبط صدا فعلاً خاموشه.", 400)
		return nil
	}
	meta, ok := isAudioEnc(metadata)
	if audio == nil || !ok {
		bad(w, "صدا کامل نیست. دوباره ضبط کن.", 400)
		return nil
	}
	if len(audio.data) == 0 || len(audio.data) > maxAudioSealed {
		bad(w, "صدا باید کمتر از ۱ مگابایت باشه.", 413)
		return nil
	}
	return &meta
}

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
