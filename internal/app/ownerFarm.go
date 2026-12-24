package app

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strconv"
	"sync"

	"github.com/mickey9910326/mogugi/lib/event"
	"github.com/mickey9910326/mogugi/lib/packet"
)

const farmRecordsFileName = "farm_records.json"

// farmRecord is a character's farm as last seen on entering it.
type farmRecord struct {
	At    int64             `json:"at"` // unix seconds
	Items []packet.FarmItem `json:"items"`
}

var (
	farmRecordsMu     sync.Mutex
	errFarmRecordsBad = errors.New(farmRecordsFileName + " is corrupt")
)

func farmRecordsPath() string { return DataPath(farmRecordsFileName) }

// loadFarmRecords reads all records by character id; a missing file is empty.
func loadFarmRecords() (map[string]farmRecord, error) {
	recs := map[string]farmRecord{}
	b, err := os.ReadFile(farmRecordsPath())
	if errors.Is(err, os.ErrNotExist) {
		return recs, nil
	}
	if err != nil {
		return recs, err
	}
	if err := json.Unmarshal(b, &recs); err != nil || recs == nil {
		return map[string]farmRecord{}, errFarmRecordsBad
	}
	return recs, nil
}

// saveFarmRecord replaces one character's record atomically. A corrupt file is
// kept as .bak; one that cannot be read is left alone.
func saveFarmRecord(id uint64, rec farmRecord) error {
	farmRecordsMu.Lock()
	defer farmRecordsMu.Unlock()
	path := farmRecordsPath()
	recs, err := loadFarmRecords()
	if errors.Is(err, errFarmRecordsBad) {
		err = os.Rename(path, path+".bak")
	}
	if err != nil {
		return err
	}
	recs[strconv.FormatUint(id, 10)] = rec
	b, err := json.MarshalIndent(recs, "", "  ")
	if err != nil {
		return err
	}
	f, err := os.CreateTemp(filepath.Dir(path), farmRecordsFileName+".*.tmp")
	if err != nil {
		return err
	}
	_, err = f.Write(b)
	if cerr := f.Close(); err == nil {
		err = cerr
	}
	if err == nil {
		err = os.Rename(f.Name(), path)
	}
	if err != nil {
		_ = os.Remove(f.Name())
	}
	return err
}

// handlePrivateFarm records the facilities of the receiver's own farm. Other
// players' farms and replays are skipped.
func (t *eventPublisher) handlePrivateFarm(p *packet.GamePacket) {
	if t.readOnly.Load() {
		return
	}
	farm, err := packet.ParsePrivateFarm(p.Msg)
	if err != nil {
		itemLogger.Printf("farm: %v", err)
		t.noteFarmFailure(p, farm.OwnerId)
		return
	}
	if p.Id == 0 || farm.OwnerId != p.Id {
		return
	}
	if err := saveFarmRecord(p.Id, farmRecord{At: p.At.Unix(), Items: farm.Items}); err != nil {
		itemLogger.Printf("farm: save record: %v", err)
		return
	}
	itemLogger.Printf("farm: recorded %d facilities", len(farm.Items))
	t.Lock()
	if p.Id == t.ownerId {
		t.farmFailed = false
	}
	t.Unlock()
	t.publishOwnerFarm(p.Id, p.At.Unix())
	t.publishOwnerReads(p.At.Unix())
}

// publishOwnerFarm sends the local character's farm record to clients, unless
// id is not the current owner or a replay must not get today's record.
func (t *eventPublisher) publishOwnerFarm(id uint64, at int64) {
	if t.readOnly.Load() {
		return
	}
	recs, err := loadFarmRecords()
	if err != nil {
		itemLogger.Printf("farm: load records: %v", err)
	}
	key := strconv.FormatUint(id, 10)
	rec, ok := recs[key]
	e := &event.EventOwnerFarm{
		EventBase:  event.EventBase{EventId: event.EventIdOwnerFarm, At: at, Id: key},
		Recorded:   ok,
		Count:      len(rec.Items),
		RecordedAt: rec.At,
		Items:      rec.Items,
	}
	t.Lock()
	if id != t.ownerId {
		t.Unlock()
		return
	}
	t.ownerFarm = e
	t.Unlock()
	t.publish(e)
}
