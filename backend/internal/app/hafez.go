package app

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"sync"
	"time"
)

// Ganjoor Hafez corpus client, mirroring lib/hafez.ts (cached ids + per-poem cache).
const ganjoorAPI = "https://api.ganjoor.net/api/ganjoor"

var httpClient = &http.Client{Timeout: 8 * time.Second}

type Ghazal struct {
	ID       int         `json:"id"`
	Title    string      `json:"title"`
	Couplets [][2]string `json:"couplets"`
	Summary  *string     `json:"summary"`
}

var (
	ghazalIDsMu  sync.Mutex
	ghazalIDs    []int
	ghazalIDsErr error
	ghazalIDsSet bool

	poemsMu sync.Mutex
	poems   = map[int]*Ghazal{}
)

func fetchJSON(url string, out any) error {
	resp, err := httpClient.Get(url)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return fmt.Errorf("ganjoor %d", resp.StatusCode)
	}
	return json.NewDecoder(resp.Body).Decode(out)
}

func getGhazalIDs() ([]int, error) {
	ghazalIDsMu.Lock()
	defer ghazalIDsMu.Unlock()
	if ghazalIDsSet {
		return ghazalIDs, ghazalIDsErr
	}
	var d struct {
		Cat struct {
			Poems []struct {
				ID int `json:"id"`
			} `json:"poems"`
		} `json:"cat"`
	}
	err := fetchJSON(ganjoorAPI+"/cat/24?poems=true", &d)
	if err != nil {
		// Do not cache failures: one transient Ganjoor/network error must not
		// take every fal down until the next backend restart. Retry next call.
		return nil, err
	}
	if len(d.Cat.Poems) == 0 {
		return nil, fmt.Errorf("ganjoor returned no ghazals")
	}
	ghazalIDs = make([]int, 0, len(d.Cat.Poems))
	for _, p := range d.Cat.Poems {
		ghazalIDs = append(ghazalIDs, p.ID)
	}
	ghazalIDsErr = nil
	ghazalIDsSet = true
	return ghazalIDs, nil
}

func getGhazal(id int) (*Ghazal, error) {
	poemsMu.Lock()
	if g, ok := poems[id]; ok {
		poemsMu.Unlock()
		return g, nil
	}
	poemsMu.Unlock()

	var d struct {
		ID          int     `json:"id"`
		Title       string  `json:"title"`
		PoemSummary *string `json:"poemSummary"`
		Verses      []struct {
			Position int    `json:"versePosition"`
			Text     string `json:"text"`
		} `json:"verses"`
	}
	if err := fetchJSON(fmt.Sprintf("%s/poem/%d?catInfo=false&catPoems=false&rhymes=false&recitations=false&images=false&songs=false&comments=false&verseDetails=true&navigation=false&relatedpoems=false", ganjoorAPI, id), &d); err != nil {
		return nil, err
	}
	g := &Ghazal{ID: d.ID, Title: d.Title, Couplets: [][2]string{}}
	for _, v := range d.Verses {
		if v.Position == 0 {
			g.Couplets = append(g.Couplets, [2]string{v.Text, ""})
		} else if v.Position == 1 && len(g.Couplets) > 0 {
			g.Couplets[len(g.Couplets)-1][1] = v.Text
		}
	}
	if d.PoemSummary != nil {
		s := strings.ReplaceAll(*d.PoemSummary, "\u00a0", " ")
		s = strings.TrimSpace(strings.TrimPrefix(s, "هوش مصنوعی:"))
		if s != "" {
			g.Summary = &s
		}
	}
	poemsMu.Lock()
	poems[id] = g
	poemsMu.Unlock()
	return g, nil
}

func isGhazal(id int) bool {
	ids, err := getGhazalIDs()
	if err != nil {
		return false
	}
	for _, v := range ids {
		if v == id {
			return true
		}
	}
	return false
}
