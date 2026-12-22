package app

import (
	"context"
	"reflect"
	"testing"
	"time"

	"github.com/irusan-fanclub/mogugi/lib/event"
	"github.com/irusan-fanclub/mogugi/lib/packet"
	"github.com/irusan-fanclub/mogugi/lib/util"
)

const condOwner = uint64(4503599627370500)

// condTimers stands in for time.AfterFunc; fire runs the pending callbacks,
// stopped ones too, as a timer that lost the race with Stop would.
type condTimers struct {
	fns   []func()
	armed int
}

func (c *condTimers) after(d time.Duration, f func()) func() bool {
	if d != time.Second {
		panic("unexpected delay " + d.String())
	}
	c.armed++
	c.fns = append(c.fns, f)
	return func() bool { return true }
}

func (c *condTimers) fire() {
	fns := c.fns
	c.fns = nil
	for _, f := range fns {
		f()
	}
}

func condPublisher() (*eventPublisher, *condTimers) {
	p, timers := newTestPublisher(), &condTimers{}
	p.condAfter = timers.after
	p.ownerId, p.ownerName = condOwner, "me"
	watch(p)
	return p, timers
}

// condClients holds each publisher's watching client and what it received.
var condClients = map[*eventPublisher]*condClient{}

type condClient struct {
	ch  chan []event.IEvent
	got []*event.EventOwnerConditions
}

func watch(p *eventPublisher) {
	c := &condClient{ch: make(chan []event.IEvent, 10000)}
	p.clientMap = map[uint32]*eventClient{1: {ctx: context.Background(), ch: c.ch}}
	condClients[p] = c
}

func mabiAt(at time.Time) uint64 {
	_, offset := at.In(util.MabiZone).Zone()
	return uint64(at.Unix()+int64(offset)+62135596800) * 1000
}

const never = ^uint64(0)

func condAdd(id uint64, cc uint32, expiry uint64, params string) *packet.GamePacket {
	return &packet.GamePacket{At: time.Now(), Op: packet.OpcodeCharacterConditionUpdate, Id: id, Msg: packet.Message{
		packet.NewMessageElemByte(1), packet.NewMessageElemInt(cc), packet.NewMessageElemLong(expiry),
		packet.NewMessageElemString(params), packet.NewMessageElemLong(0),
		packet.NewMessageElemString(""), packet.NewMessageElemString(""),
	}}
}

func condRemove(id uint64, cc uint32) *packet.GamePacket {
	return &packet.GamePacket{At: time.Now(), Op: packet.OpcodeCharacterConditionUpdate, Id: id, Msg: packet.Message{
		packet.NewMessageElemByte(0), packet.NewMessageElemInt(cc),
	}}
}

func conditionEvents(p *eventPublisher) []*event.EventOwnerConditions {
	p.flushNow()
	c := condClients[p]
	for len(c.ch) > 0 {
		for _, e := range <-c.ch {
			if ce, ok := e.(*event.EventOwnerConditions); ok {
				c.got = append(c.got, ce)
			}
		}
	}
	return c.got
}

func lastConditions(t *testing.T, p *eventPublisher) []packet.OwnerCondition {
	t.Helper()
	evs := conditionEvents(p)
	if len(evs) == 0 {
		t.Fatal("no condition event")
	}
	return evs[len(evs)-1].Conditions
}

func conds(c ...packet.OwnerCondition) []packet.OwnerCondition {
	return append([]packet.OwnerCondition{}, c...)
}

func cond(id uint32, params string) packet.OwnerCondition {
	return packet.OwnerCondition{Id: id, Params: params}
}

func TestOwnerConditions_SnapshotThenAddReplaceRemove(t *testing.T) {
	p, timers := condPublisher()
	p.setOwnerConditions([]packet.OwnerCondition{{Id: 9, Params: "B:4:1;", Expiry: never}, {Id: 2, Expiry: 0}}, time.Now().Unix())
	if got, want := lastConditions(t, p), conds(cond(2, ""), cond(9, "B:4:1;")); !reflect.DeepEqual(got, want) {
		t.Fatalf("snapshot = %+v, want %+v", got, want)
	}

	p.handlePacket(condAdd(condOwner, 5, never, "A:4:1;"))
	timers.fire()
	if got, want := lastConditions(t, p), conds(cond(2, ""), cond(5, "A:4:1;"), cond(9, "B:4:1;")); !reflect.DeepEqual(got, want) {
		t.Fatalf("add = %+v, want %+v", got, want)
	}
	p.handlePacket(condAdd(condOwner, 5, never, "A:4:2;"))
	timers.fire()
	if got := lastConditions(t, p); got[1].Params != "A:4:2;" {
		t.Fatalf("replace = %+v", got)
	}
	p.handlePacket(condRemove(condOwner, 9))
	p.handlePacket(condRemove(condOwner, 2))
	p.handlePacket(condRemove(condOwner, 5))
	timers.fire()
	if got := lastConditions(t, p); got == nil || len(got) != 0 {
		t.Fatalf("remove all = %#v, want empty", got)
	}
}

func TestOwnerConditions_Ignored(t *testing.T) {
	p, timers := condPublisher()
	// Before the first snapshot.
	p.handlePacket(condAdd(condOwner, 5, never, ""))
	if timers.armed != 0 || len(conditionEvents(p)) != 0 {
		t.Fatal("a change before the snapshot was taken")
	}
	p.setOwnerConditions(conds(), time.Now().Unix())

	short := condAdd(condOwner, 5, never, "")
	short.Msg = short.Msg[:3]
	badParams := condAdd(condOwner, 5, never, "")
	badParams.Msg[3] = packet.NewMessageElemInt(1)
	for _, pk := range []*packet.GamePacket{
		condAdd(condOwner+1, 5, never, ""), short, badParams, condRemove(condOwner, 77),
	} {
		p.handlePacket(pk)
	}
	timers.fire()
	if timers.armed != 0 || len(conditionEvents(p)) != 1 {
		t.Errorf("armed=%d events=%d, want only the snapshot", timers.armed, len(conditionEvents(p)))
	}
}

func TestOwnerConditions_UnchangedAndBurst(t *testing.T) {
	p, timers := condPublisher()
	p.setOwnerConditions([]packet.OwnerCondition{{Id: 5, Params: "A:4:1;", Expiry: never}}, time.Now().Unix())

	p.handlePacket(condAdd(condOwner, 5, never, "A:4:1;"))
	if timers.armed != 0 {
		t.Fatal("an unchanged re-add armed the timer")
	}
	// A later expiry does not show in the event.
	p.handlePacket(condAdd(condOwner, 5, mabiAt(time.Now().Add(time.Hour)), "A:4:1;"))
	timers.fire()
	if n := len(conditionEvents(p)); n != 1 {
		t.Fatalf("got %d events, want only the snapshot's", n)
	}

	before := timers.armed
	for i := range 100 {
		p.handlePacket(condAdd(condOwner, uint32(100+i), never, ""))
		p.handlePacket(condRemove(condOwner, uint32(100+i)))
	}
	p.handlePacket(condAdd(condOwner, 6, never, ""))
	if timers.armed != before+1 || len(conditionEvents(p)) != 1 {
		t.Fatalf("armed=%d events=%d during the burst", timers.armed-before, len(conditionEvents(p)))
	}
	timers.fire()
	if n := len(conditionEvents(p)); n != 2 {
		t.Fatalf("got %d events, want one for the burst", n)
	}
	if got, want := lastConditions(t, p), conds(cond(5, "A:4:1;"), cond(6, "")); !reflect.DeepEqual(got, want) {
		t.Errorf("final = %+v, want %+v", got, want)
	}
	if n := len(ownerProfileEvents(p)); n != 0 {
		t.Errorf("condition changes published %d profile events", n)
	}
}

func TestOwnerConditions_Expiry(t *testing.T) {
	p, timers := condPublisher()
	past, future := mabiAt(time.Now().Add(-time.Hour)), mabiAt(time.Now().Add(time.Hour))
	p.setOwnerConditions([]packet.OwnerCondition{{Id: 1, Expiry: past}, {Id: 2, Expiry: future}, {Id: 3, Expiry: never}}, time.Now().Unix())
	if got, want := lastConditions(t, p), conds(cond(2, ""), cond(3, "")); !reflect.DeepEqual(got, want) {
		t.Fatalf("got %+v, want %+v", got, want)
	}
	// An expired one that comes back is sent again.
	p.handlePacket(condAdd(condOwner, 1, future, ""))
	timers.fire()
	if n := len(lastConditions(t, p)); n != 3 {
		t.Errorf("got %d conditions, want 3", n)
	}
}

func TestOwnerConditions_ReplayExpiryUsesPacketTime(t *testing.T) {
	p, _ := condPublisher()
	p.SetReadOnly(true)
	then := time.Now().Add(-100 * 24 * time.Hour)
	p.packetAt.Store(then.Unix())
	p.setOwnerConditions([]packet.OwnerCondition{{Id: 1, Expiry: mabiAt(then.Add(time.Hour))}}, then.Unix())
	if n := len(lastConditions(t, p)); n != 1 {
		t.Errorf("got %d conditions, want 1", n)
	}
}

func TestOwnerConditions_NewClientGetsThem(t *testing.T) {
	p, timers := condPublisher()
	leadConditions := func() []packet.OwnerCondition {
		p.Lock()
		defer p.Unlock()
		for _, e := range p.leadEventsLocked(false) {
			if ce, ok := e.(*event.EventOwnerConditions); ok {
				return ce.Conditions
			}
		}
		return nil
	}
	if got := leadConditions(); got != nil {
		t.Fatalf("before a snapshot: %+v", got)
	}
	p.setOwnerConditions(conds(), time.Now().Unix())
	p.handlePacket(condAdd(condOwner, 5, never, ""))
	if got, want := leadConditions(), conds(cond(5, "")); !reflect.DeepEqual(got, want) {
		t.Fatalf("lead = %+v, want %+v", got, want)
	}
	// Reverted before the timer: the new client still has to hear of it.
	p.handlePacket(condRemove(condOwner, 5))
	timers.fire()
	if got := lastConditions(t, p); got == nil || len(got) != 0 {
		t.Errorf("after revert = %#v, want empty", got)
	}
}

func TestOwnerConditions_DroppedOnOwnerChangeAndReset(t *testing.T) {
	for name, drop := range map[string]func(*eventPublisher){
		"owner change": func(p *eventPublisher) { p.setOwnerCharacter(condOwner+1, "other") },
		"reset":        func(p *eventPublisher) { p.switchReader(nil, "replay", true) },
		"close": func(p *eventPublisher) {
			ctx, cancel := context.WithCancel(context.Background())
			cancel()
			p.ctx = ctx
		},
	} {
		t.Run(name, func(t *testing.T) {
			p, timers := condPublisher()
			p.ctx = context.Background()
			p.packetCh = make(chan *packet.GamePacket)
			p.setOwnerConditions(conds(), time.Now().Unix())
			p.handlePacket(condAdd(condOwner, 5, never, ""))
			before := len(conditionEvents(p))
			drop(p)
			timers.fire()
			if n := len(conditionEvents(p)); n != before {
				t.Errorf("got %d events, want none after the drop", n-before)
			}
		})
	}
}

func TestOwnerConditions_FromSnapshotPacketAndUnreadSnapshot(t *testing.T) {
	withTestItemDB(t)
	p := newTestPublisher()
	watch(p)
	p.handleChannelCharacterInfo(giantSnapshotPacket(t))
	if got := lastConditions(t, p); got == nil {
		t.Fatal("snapshot read its conditions, want a list")
	}
	short := giantSnapshotPacket(t)
	short.Msg = short.Msg[:100]
	p.publishOwnerProfile(short)
	if got := lastConditions(t, p); got != nil {
		t.Errorf("unread = %+v, want null", got)
	}
}

// Run with -race: the real timer against the packet loop and a reader switch.
func TestOwnerConditions_RealTimer(t *testing.T) {
	p, _ := condPublisher()
	p.condAfter = func(_ time.Duration, f func()) func() bool { return time.AfterFunc(time.Microsecond, f).Stop }
	p.setOwnerConditions(conds(), time.Now().Unix())
	for i := range 200 {
		p.handlePacket(condAdd(condOwner, uint32(i), never, ""))
		if i%50 == 49 {
			p.setOwnerCharacter(condOwner, "me")
			p.Lock()
			p.dropOwnerConditionsLocked()
			p.Unlock()
			p.setOwnerConditions(conds(), time.Now().Unix())
		}
	}
	time.Sleep(10 * time.Millisecond)
}
