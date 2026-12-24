package event

import (
	"encoding/json"

	"github.com/mickey9910326/mogugi/lib/packet"
)

type EventId int16

const (
	EventIdEntityAppear EventId = 1 + iota
	EventIdEntityDisappear
	EventIdDamage
	EventIdCharacterConditionEnable
	EventIdCharacterConditionDisable
	EventIdFinish
	EventIdEntityEquipItem
	EventIdEntityUnequipItem
	EventIdEntityUpdateBody
	EventIdStatUpdate
	EventIdChat
	EventIdNotice
	EventIdChangeStance
	EventIdOwnerCharacter
	EventIdSkillCast
	EventIdBardsong
	EventIdSkillUse
	EventIdSkillPrepareStart
	EventIdSkillStop
	EventIdMaxLife
	EventIdEntityDown
	EventIdCaptureStatus
	EventIdOwnerEquipment
	EventIdOwnerStats
	EventIdBardsongPulse
	EventIdEntityLife
	EventIdEntityDeath
	EventIdEntityInvincible
	EventIdClockShift
	EventIdOwnerProfile
	EventIdTuairim
)

// Persisted ids past the iota list are explicit so branches cannot collide.
const (
	EventIdChestOpened EventId = 43
	EventIdPartyChest  EventId = 44
	EventIdGameMessage EventId = 45
	EventIdParty       EventId = 46
)

// System-level events use negative IDs so they can be filtered out
// from persistence.
const (
	EventIdMessageBox EventId = -1 - iota
	EventIdSessionReset
	EventIdConfigChanged
	EventIdSourceChanged
	EventIdHistoryEvicted
	EventIdBattleBoundary
	EventIdZone
	EventIdOwnerFarm
	EventIdOwnerConditions
	EventIdOwnerExtraSets
	EventIdOwnerReads
)

type IEvent interface {
	GetEventId() EventId
}

type EventBase struct {
	EventId EventId
	At      int64
	Id      string
}

func (t *EventBase) GetEventId() EventId {
	return t.EventId
}

func (t *EventBase) GetAt() int64 {
	return t.At
}

type EventEntityAppear struct {
	EventBase
	Name      string
	RaceId    uint32
	Height    float32
	Weight    float32
	Upper     float32
	Lower     float32
	GuildName string
	OwnerId   string
	// Look fields feed the character simulator; omitted when zero.
	SkinColor     uint8  `json:"SkinColor,omitempty"`
	EyeType       uint16 `json:"EyeType,omitempty"`
	EyeColor      uint8  `json:"EyeColor,omitempty"`
	LeftEyeColor  uint8  `json:"LeftEyeColor,omitempty"`
	RightEyeColor uint8  `json:"RightEyeColor,omitempty"`
	MouthType     uint16 `json:"MouthType,omitempty"`
}

type EventEntityDisappear struct {
	EventBase
}

type EventDamage struct {
	EventBase
	TargetId   string
	SkillId    uint16
	Damage     float32
	IsCritical bool
	IsDelayed  bool
	// IsFinish marks the killing blow; omitted when false to keep logs small.
	IsFinish bool `json:",omitempty"`
}

type EventCharacterConditionEnable struct {
	EventBase
	CCId       uint32
	DisableAt  float64
	AttackerId string
	// ClockGen is the clock generation DisableAt was converted under; a later shift moves only older ones.
	ClockGen int `json:",omitempty"`
	// LocalClock marks a DisableAt derived from capture time, which no clock shift applies to.
	LocalClock bool `json:",omitempty"`
	// Params carries the condition's magnitudes; see lib/packet.
	Params map[string]string
}

// EventClockShift moves every already published local DisableAt by ShiftSec
// seconds; the server clock estimate changed after they were converted.
type EventClockShift struct {
	EventBase
	ShiftSec float64
	// Gen is the clock generation this shift creates.
	Gen int
}

type EventCharacterConditionDisable struct {
	EventBase
	CCId uint32
}

type EventFinish struct {
	EventBase
	AttackerId string
}

type EventEntityEquipItem struct {
	EventBase
	PocketType uint32
	ItemId     uint32
	Color1     string
	Color2     string
	Color3     string
	Color5     string
	Color6     string
	Color7     string
}

type EventEntityUnequipItem struct {
	EventBase
	PocketType uint32
}

type EventEntityUpdateBody struct {
	EventBase
	Height float32
	Weight float32
	Upper  float32
	Lower  float32
}

type EventStatUpdate struct {
	EventBase
	// Raw bytes payload forwarded to the frontend for interpretation.
	Data []byte
}

// Only found in old records; no longer produced.
type EventChat struct {
	EventBase
	Channel uint8
	From    string
	Message string
}

// Only found in old records; no longer produced.
// EventNotice carries a 0x526D notice. Category separates a message about
// the local character (4) from server-wide (2) and world-event (3) broadcasts;
// it is on the event because consumers cannot recover it from Message.
type EventNotice struct {
	EventBase
	Category uint8
	Message  string
}

// EventGameMessage is one chat-like game message (0x526C/526D/5287/8EA8/5276).
// Id is the sender EID; SenderKind is server, self, player, npc or other.
type EventGameMessage struct {
	EventBase
	AtMs       int64
	Opcode     string
	Type       string
	From       string
	SenderKind string
	Message    string
}

type ChestItem struct {
	ItemClass uint32
	Count     uint32
	// Enchant scrolls only: the OptionSet id they grant (prefix or suffix).
	Enchant uint32 `json:"Enchant,omitempty"`
}

// EventChestOpened is one personal chest; Id is the chest owner's EID.
type EventChestOpened struct {
	EventBase
	Items []ChestItem
}

type PartyChestItem struct {
	ItemClass uint32
	Count     uint32
	Winner    string
}

// EventPartyChest is the full party chest state after each change; Id is the
// local character's EID.
type EventPartyChest struct {
	EventBase
	Members []string
	Items   []PartyChestItem
	Done    bool
}

type EventChangeStance struct {
	EventBase
	Stance uint8
}

// EventSkillCast fires when an entity's skill goes off, damaging or not.
// Id is the caster. Superseded by EventSkillUse, which covers far more of the
// same ground (263 skills / 13,926 casters against 13 / 141 in one capture).
type EventSkillCast struct {
	EventBase
	SkillId uint16
}

// EventBardsong carries a bard-song announcement's magnitudes.
// Only found in old records; no longer produced.
type EventBardsong struct {
	EventBase
	Performer string
	Song      string
	Bonuses   map[string]float64
	IsEnd     bool
}

// EventBardsongPulse fires from the performer's 0x9093 kind-21 effect while
// a bard song plays. Id is the performer; Targets lists the entities the song
// reached on this pulse (each gets the buff for a fixed span), or is empty
// with Stop set when the performer stops. The EventBardsong announcement
// reaches the whole party even when the local player was out of range, so
// this is the only per-entity signal.
type EventBardsongPulse struct {
	EventBase
	Targets []string
	Stop    bool
}

// EventSkillUse fires from the broadcast combat-action packet (0x7936) for
// the attacker's sub-packet, damaging or not — the only broadcast source
// that also sees buff and utility skills, unlike EventDamage's SkillId.
type EventSkillUse struct {
	EventBase
	SkillId uint16
}

// EventOwnerCharacter announces the local character (name may lag until known).
type EventOwnerCharacter struct {
	EventBase
	Name string
}

// EventSkillPrepareStart fires when the local player starts channeling a
// skill (0x6984). Self-only: no broadcast source sees this for anyone else.
type EventSkillPrepareStart struct {
	EventBase
	SkillId uint16
}

// EventSkillStop fires when the local player's channeled skill ends
// (0x698B). The opcode itself carries no skill id; SkillId is the one
// remembered from the matching EventSkillPrepareStart.
type EventSkillStop struct {
	EventBase
	SkillId uint16
}

// EventHistoryEvicted tells the frontend that history before At was dropped.
// Present lists the entity ids the backend still knows (EntityAppear id format).
type EventHistoryEvicted struct {
	EventBase
	Present []string
}

// EventBattleBoundary marks At as the start of a new battle segment.
// Present lists the entity ids the backend still knows.
type EventBattleBoundary struct {
	EventBase
	Present []string
}

// EventParty is the local character's party roster after a change; Id is
// that character. No members means it is not in a party.
type EventParty struct {
	EventBase
	Members []PartyMember
}

// PartyMember is one roster entry; Id uses the EntityAppear id format.
type PartyMember struct {
	Id   string
	Name string
}

// EventZone tells clients whether the local player is inside a dungeon.
type EventZone struct {
	EventBase
	InDungeon bool
}

type EventMessageBox struct {
	EventBase
	Message string
}

// EventConfigChanged carries the saved /api/config fields after a PUT.
type EventConfigChanged struct {
	EventBase
	Config json.RawMessage
}

// EventSessionReset signals the frontend to wipe per-session state.
// Reason values: "channel_switch", "idle_fallback".
type EventSessionReset struct {
	EventBase
	Reason string
}

// EventMaxLife reports an entity's maximum life from the public stat
// update (0x7532), published only when first seen or changed (phase swap).
type EventMaxLife struct {
	EventBase
	MaxLife float64
}

// EventEntityLife reports a boss's current life from the public stat
// update (0x7532), throttled to one change per second.
type EventEntityLife struct {
	EventBase
	Life float64
}

// EventEntityDeath reports a player dying (0x53FC) or reviving (0x53FD for
// the owner, public life back above zero for anyone).
type EventEntityDeath struct {
	EventBase
	Dead bool
}

// EventEntityInvincible is the 0x7533 flag as older logs recorded it; it is
// now published as condition 91000 and only read back from those logs.
type EventEntityInvincible struct {
	EventBase
	On bool
}

// EventEntityDown fires once when a tracked boss's public life (0x7532)
// crosses zero — the definitive kill signal for run summaries.
type EventEntityDown struct {
	EventBase
}

// EventCaptureStatus reports live packet-capture health, published by the
// connection watchdog on any state change and included in a new client's
// initial snapshot. LastPacketAt is 0 if no reader has ever been installed.
type EventCaptureStatus struct {
	EventBase
	NpcapOk      bool
	GameDetected bool
	Capturing    bool
	LastPacketAt int64
}

// EquipmentItem is one item of the local character. Item holds the
// internal/app IndexItem (same JSON as /api/item-index); typed any because
// lib/event cannot import internal/app.
type EquipmentItem struct {
	Pocket uint32 `json:"pocket"`
	EID    string `json:"eid"`
	Item   any    `json:"item"`
}

// EventOwnerEquipment carries the whole worn set and the activated totems.
// Sent on snapshot, on every change to either, and in a new client's initial batch.
type EventOwnerEquipment struct {
	EventBase
	Items  []EquipmentItem
	Totems []EquipmentItem // any pocket, ordered by EID; null until a snapshot is read
	// Null until the snapshot and the login settings are read.
	MagicCircles *OwnerMagicCircles `json:",omitempty"`
}

// ExtraSetItem is one item of an extra equipment set; Slot 0-8 as in the game.
type ExtraSetItem struct {
	Slot uint32 `json:"slot"`
	EID  string `json:"eid"`
	Item any    `json:"item"`
}

// ExtraSetTitles is the titles of an extra equipment set, 0 = takes it off.
// Without the ids the set has none and keeps the worn titles.
type ExtraSetTitles struct {
	TitleId       *uint32 `json:"titleId,omitempty"`
	OptionTitleId *uint32 `json:"optionTitleId,omitempty"`
}

// ExtraSet is one unlocked extra equipment set. Switching exchanges its ticked
// slots with the worn ones, so in the set in use those hold the own gear.
type ExtraSet struct {
	Index      int             `json:"index"`
	Swap       *int            `json:"swap,omitempty"` // bit n = slot n is exchanged; read at login
	Items      []ExtraSetItem  `json:"items"`
	Titles     *ExtraSetTitles `json:"titles,omitempty"`   // omitted when not known
	EchoSwap   *int            `json:"echoSwap,omitempty"` // like Swap
	EchoStones []ExtraSetItem  `json:"echoStones"`
}

// EventOwnerExtraSets carries the extra equipment sets of the local character.
type EventOwnerExtraSets struct {
	EventBase
	Active    *int32          // set in use, -1 = off; null when not read
	OwnTitles *ExtraSetTitles `json:",omitempty"` // the titles from before the set in use; omitted when not known
	Sets      []ExtraSet
}

// ReadState is one record of the character that the game has sent. At is unix
// seconds, 0 when only a failed one came; Failed = this version cannot read it.
type ReadState struct {
	At     int64 `json:"at"`
	Failed bool  `json:"failed,omitempty"`
}

// EventOwnerReads tells what was read of the local character; null = not yet.
type EventOwnerReads struct {
	EventBase
	Replay    bool // what is missing cannot be read later
	Character *ReadState
	ExtraSets *ReadState
	Ticks     *ReadState // which slots each extra set replaces
	Circles   *ReadState
	Farm      *ReadState
}

// MagicCircle is one drawn magic circle: its ability id and level.
type MagicCircle struct {
	Ability int `json:"ability"`
	Level   int `json:"level"`
}

// OwnerMagicCircles is the character's magic circle sets as of the login at At.
// A null cell is empty; ability 0 is a circle not found in the inventory.
type OwnerMagicCircles struct {
	At   int64              `json:"at"`
	Sets [4][3]*MagicCircle `json:"sets"`
}

// EventOwnerStats carries the local character's derived stat panel; the
// publisher only sends it when a value actually changed.
type EventOwnerStats struct {
	EventBase
	Panel packet.Panel
}

// EventOwnerProfile carries titles, grandmaster talent, arcana, ogham runes and
// skill ranks from the 0x5209 snapshot (whole-set replace; 0x8FC7 rewrites the
// titles). Each section is null when it could not be read.
type EventOwnerProfile struct {
	EventBase
	Profile packet.OwnerProfile
}

// EventOwnerFarm carries the local character's recorded farm facilities;
// RecordedAt (unix seconds) is when the farm was last entered.
type EventOwnerFarm struct {
	EventBase
	Recorded   bool
	Count      int
	RecordedAt int64
	Items      []packet.FarmItem
}

// EventOwnerConditions is the local character's active conditions, by id;
// null until read. A system event: the logs already have each condition change.
type EventOwnerConditions struct {
	EventBase
	Conditions []packet.OwnerCondition `json:"conditions"`
}

// EventTuairim is the local character's 信念值 gauge (stat 198) and its cap.
// It rises 0.1667/s in combat and drops to 0 when 信念值強化 (CC 428) fires.
type EventTuairim struct {
	EventBase
	Value float64
	Max   float64
}

// SourceState describes where events come from: live capture or a replay.
type SourceState struct {
	Mode     string // "live" | "replay"
	File     string // replay file base name
	Done     int64
	Total    int64
	Finished bool
	Err      string
	Notice   string
	// ClientVersion is the game client build, e.g. "tw169"; empty if unknown.
	ClientVersion string `json:"ClientVersion,omitempty"`
}

// EventSourceChanged is broadcast when the event source or replay progress changes.
type EventSourceChanged struct {
	EventBase
	SourceState
}
