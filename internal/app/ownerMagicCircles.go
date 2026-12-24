package app

import (
	"github.com/mickey9910326/mogugi/lib/event"
	"github.com/mickey9910326/mogugi/lib/packet"
)

// magicCircleSets is the last 0x5BEB; another character's login leaves it unused.
type magicCircleSets struct {
	owner uint64
	at    int64
	eids  packet.MagicCircleSets
}

// handleClientOption keeps the magic circle sets and the extra set options of the login settings. Later
// changes in the game's window reach the server only, so these stay as of login.
func (t *eventPublisher) handleClientOption(p *packet.GamePacket) {
	id, sets, err := packet.ParseMagicCircleSets(p.Msg)
	optionsOwner, options, optionsErr := packet.ParseExtraSetOptions(p.Msg)
	at := p.At.Unix()
	t.Lock()
	t.magicSets = nil
	if err == nil {
		t.magicSets = &magicCircleSets{owner: id, at: at, eids: sets}
	}
	t.extraTitled = nil // a new login: the set may have been switched elsewhere
	t.extraSetOptions = nil
	if optionsErr == nil {
		t.extraSetOptions = &extraSetOptions{owner: optionsOwner, sets: options}
	}
	publish := t.ownerItems != nil
	t.Unlock()
	if err != nil {
		itemLogger.Printf("magic circle sets: %v", err)
	}
	if publish {
		t.publishOwnerEquipment(at)
		t.publishExtraSets(at)
	}
}

// ownerMagicCirclesLocked resolves the sets against the inventory, so no EID
// leaves the backend. Nil until both were read. Caller holds t.Lock.
func (t *eventPublisher) ownerMagicCirclesLocked() *event.OwnerMagicCircles {
	if t.ownerItems == nil || t.magicSets == nil || t.magicSets.owner != t.ownerId {
		return nil
	}
	out := &event.OwnerMagicCircles{At: t.magicSets.at}
	for s, set := range t.magicSets.eids {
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
