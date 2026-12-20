package app

import (
	"encoding/json"
	"testing"
)

// The public page lists only sofrehs whose owner opted in AND that use
// a built-in design with no custom uploaded image.
func TestPublicPageEligibility(t *testing.T) {
	setupTicketTest(t)
	_, err := sqldb.Exec(`INSERT INTO sofreh (id,owner_salt,owner_hash,name,design,image,created_at,group_id,page,is_public) VALUES
	 ('builtin','s','h','داخلی','kashan',NULL,1,'builtin',0,1),
	 ('custom','s','h','عکس خودم','upload','photo.webp',2,'custom',0,1),
	 ('builtinimg','s','h','طرح با عکس','toranj','photo.webp',3,'builtinimg',0,1),
	 ('private','s','h','خصوصی','gelim',NULL,4,'private',0,0),
	 ('gone','s','h','حذف‌شده','lori',NULL,5,'gone',0,1);
	 UPDATE sofreh SET deleted_at=6 WHERE id='gone'`)
	if err != nil {
		t.Fatal(err)
	}
	bustPublicPageCache()
	body, err := publicPageJSON()
	if err != nil {
		t.Fatal(err)
	}
	var data publicPageData
	if err := json.Unmarshal(body, &data); err != nil {
		t.Fatal(err)
	}
	if data.PublicCount != 1 || len(data.Tiles) != 1 || len(data.Top) != 1 {
		t.Fatalf("publicCount=%d tiles=%v top=%v", data.PublicCount, data.Tiles, data.Top)
	}
	tile := data.Tiles[0]
	if tile[0] != "builtin" || tile[1] != "داخلی" || tile[3] != "kashan" {
		t.Fatalf("tile = %v", tile)
	}
}
