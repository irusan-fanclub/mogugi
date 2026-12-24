package app

import (
	"github.com/mickey9910326/mogugi/lib/event"
	"github.com/mickey9910326/mogugi/lib/packet"
)

// clientOption is what is used of a character's last 0x5BEB. The game does not
// send it again when the same character logs in without a restart, so it is
// kept for each character, in memory only.
type clientOption struct {
	at        int64
	circles   *packet.MagicCircleSets // nil = not read
	extraSets map[int]packet.ExtraSetOption
}

// handleClientOption keeps the settings of the login. Later changes in the
// game's window reach the server only, so these stay as of then.
func (t *eventPublisher) handleClientOption(p *packet.GamePacket) {
	if len(p.Msg) == 0 || p.Msg[0].Type() != packet.MessageElemTypeLong {
		return
	}
	id := p.Msg[0].Data().(uint64)
	at := p.At.Unix()
	o := clientOption{at: at}
	_, circles, err := packet.ParseMagicCircleSets(p.Msg)
	if err == nil {
		o.circles = &circles
	} else {
		itemLogger.Printf("magic circle sets: %v", err)
	}
	if _, sets, err := packet.ParseExtraSetOptions(p.Msg); err == nil {
		o.extraSets = sets
	}
	t.Lock()
	if t.clientOptions == nil {
		t.clientOptions = map[uint64]clientOption{}
	}
	t.clientOptions[id] = o
	t.extraTitled = nil // a new login: the set may have been switched elsewhere
	publish := t.ownerItems != nil
	t.Unlock()
	if publish {
		t.publishOwnerEquipment(at)
		t.publishExtraSets(at)
		t.publishOwnerReads(at)
	}
}

// ownerMagicCirclesLocked resolves the sets against the inventory, so no EID
// leaves the backend. Nil until both were read. Caller holds t.Lock.
func (t *eventPublisher) ownerMagicCirclesLocked() *event.OwnerMagicCircles {
	o := t.clientOptions[t.ownerId]
	if t.ownerItems == nil || o.circles == nil {
		return nil
	}
	out := &event.OwnerMagicCircles{At: o.at}
	for s, set := range o.circles {
		for i, eid := range set {
			if eid == 0 {
				continue
			}
			ability, level, _ := packet.MagicCircleAbility(t.ownerItems[eid])
			out.Sets[s][i] = &event.MagicCircle{Ability: ability, Level: level}
		}
	}
	return out
}
