package packet

import "fmt"

// OwnerProfile is the 0x5209 owner snapshot's titles, talent, arcana, ogham, skill
// ranks, ego weapons, blessing stage, conditions and supported race.
// A section is nil when the walker could not reach or read it.
type OwnerProfile struct {
	Titles     *OwnerTitles     `json:"titles"`
	Talent     *OwnerTalent     `json:"talent"`
	MultiClass *OwnerMultiClass `json:"multiClass"`
	// Ogham holds the runes equipped on the current arcana.
	Ogham []OwnerRune `json:"ogham"`
	// SkillRanks maps skill id to the raw rank byte.
	SkillRanks map[uint16]uint8 `json:"skillRanks"`
	EgoWeapons []OwnerEgoWeapon `json:"egoWeapons"`
	// Blessing is the stage (1..4) of 布蘿妮的祝福, 0 for none.
	Blessing *uint8 `json:"blessing"`
	// Stardust is nil when unread; grade 0 means the character has none.
	Stardust *OwnerStardust `json:"stardust"`
	// SupportRace is 1 for elf, 2 for giant, 0 for none or undecided.
	SupportRace *uint8 `json:"supportRace"`
	// SupportHeld is the sides whose titles are held, as SupportElf|SupportGiant.
	SupportHeld uint8 `json:"-"`
	// TrainingTalent is the talent picked at the rebirth (talentdesc.xml ID): 0 is one, 100-104 are the hero talents.
	TrainingTalent *uint8  `json:"trainingTalent,omitempty"`
	Age            *uint16 `json:"age,omitempty"`
	Rebirths       *uint16 `json:"rebirths,omitempty"`
	MaxLevel       *uint16 `json:"maxLevel,omitempty"`
	// Conditions are sent in their own event, as they change far more often.
	Conditions []OwnerCondition `json:"-"`
	// ExtraSet is the extra equipment set in use, -1 for off; nil when unread. Sent in its own event.
	ExtraSet *int32 `json:"-"`
}

// Sides of OwnerProfile.SupportHeld, numbered like SupportRace.
const (
	SupportElf   uint8 = 1
	SupportGiant uint8 = 2
)

// supportSide is the side a title stands for, 0 for other titles.
func supportSide(titleId uint32) uint8 {
	switch titleId {
	case 10053, 10054:
		return SupportElf
	case 10055, 10056:
		return SupportGiant
	}
	return 0
}

// SupportRaceOf picks the held side; with both, the equipped titles decide.
func SupportRaceOf(held uint8, titles OwnerTitles) uint8 {
	if held != SupportElf|SupportGiant {
		return held
	}
	if side := supportSide(titles.TitleId); side != 0 {
		return side
	}
	return supportSide(titles.OptionTitleId)
}

// OwnerCondition is one active condition; Expiry is MabiTime, all ones for none.
type OwnerCondition struct {
	Id     uint32 `json:"id"`
	Params string `json:"params"`
	Expiry uint64 `json:"-"`
}

// OwnerEgoWeapon is one CNewEgoWeaponComponent record; EId matches the item's
// (a string in JSON, beyond JavaScript's number precision).
type OwnerEgoWeapon struct {
	EId     uint64 `json:"eid,string"`
	Type    uint16 `json:"type"`
	Options string `json:"options"`
}

// OwnerRune is one equipped ogham rune; zero options are dropped.
type OwnerRune struct {
	Kind    uint16   `json:"kind"`
	Level   uint16   `json:"level"`
	Options []uint32 `json:"options"`
	Slot    uint16   `json:"slot"`
}

// OwnerStardust is COptionWeaponComponent. Ids are those of OptionWeapon.xml.
type OwnerStardust struct {
	Grade uint16 `json:"grade"`
	// Levels of the opened support effects: the first is SupportAbility 1.
	Levels []uint16 `json:"levels"`
	// Shapes the character can use; inferred from matching ids, not confirmed in game.
	Shapes []uint32 `json:"shapes"`
}

// OwnerTitles is CTitleMgr's equipped pair (A group, the effect source).
type OwnerTitles struct {
	TitleId       uint32 `json:"titleId"`
	OptionTitleId uint32 `json:"optionTitleId"`
}

// OwnerTalent is CTalentComponent: GrandmasterTalentId 255 means none active;
// OwnedTitleIds are talenttitle.xml ids.
type OwnerTalent struct {
	GrandmasterTalentId uint8    `json:"grandmasterTalentId"`
	OwnedTitleIds       []uint16 `json:"ownedTitleIds"`
}

// OwnerMultiClass is CMultiClassComponent; CurrentClassId 0 means none.
type OwnerMultiClass struct {
	CurrentClassId uint16       `json:"currentClassId"`
	Classes        []OwnerClass `json:"classes"`
}

// OwnerClass is one arcana record: Exp maps to a level via MultiClassCommon.xml.
type OwnerClass struct {
	ClassId     uint16 `json:"classId"`
	Exp         uint32 `json:"exp"`
	ArcanaLevel uint16 `json:"arcanaLevel"`
	// AwakeningExp is only sent by client v175 and later; nil when unread.
	AwakeningExp *uint32 `json:"awakeningExp,omitempty"`
}

// Wire shapes of the CParameter stat blocks (see iruneko character-parameter.md).
const (
	paramBlock1 = "SSSibhbhiffffiiibibiiifSbbhih"
	paramBlock2 = "ffffffffffffhihhhqhffffffffffffffffffihhhhhhhhhhhhhhhhffhhfffhhffffhhhhhhhqiiiiqqhhhhffffhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhffffffffShhiqifffffbbbbfffffffffhhhhhhhhffhhhhh"
)

// ParseOwnerProfile walks a 0x5209 owner snapshot sequentially: a port of
// iruneko's 0x5209 walker up to CMultiClassComponent. Sections read before a
// failure are still returned alongside the error.
func ParseOwnerProfile(msg Message) (OwnerProfile, error) {
	w := &profileWalker{msg: msg}
	var p OwnerProfile

	w.skip("bq") // result, character id
	w.parameter()
	if w.err == nil {
		p.history(ParseStatSnapshot(msg))
	}
	w.titleMgr(&p)
	w.skip("qSqh")                   // CMateMgr
	if job := w.u8(); w.err == nil { // CJobComponent
		p.TrainingTalent = &job
	}
	p.Stardust = w.optionWeapon()
	w.skip("iii") // SCMO, inventory width and height
	w.items()
	p.Blessing = w.blessing() // CKeyword
	p.SkillRanks = w.skillMgr()
	w.skip("bS")                 // CBannerMgr
	w.skip("bibibbbqqibbiiiibb") // CPVPMgr
	p.Conditions = w.conditionMgr()
	w.skip("qSiiqbbbibbbbS") // CGuildComponent
	w.skip("q")              // CArbeitMgr
	w.each(int(w.u32()), func() { w.skip("iii") })
	w.skip("qbbf")         // CSummonSlave
	w.skip("q")            // CSummonMaster
	w.skip("bhhii")        // CTransformMgr
	w.skip("SiqqbbqbqqbS") // CPetMgr
	w.skip("q")            // CHouseComponent
	w.skip("qbbbi")        // CTameMgr
	w.skip("iiqibbb")      // CVehicle
	w.skip("iqqb")         // CShowdownComponent
	w.skip("qi")           // CTransportComponent
	w.zero(uint64(w.u8()), "CAviationComponent")
	w.zero(uint64(w.u8()), "CSkiingComponent")
	w.zero(w.u64(), "CFarmingComponent")
	w.skip("bbSbb")       // CEventComponent
	w.skip("hh")          // CHeartStickerComponent
	w.skip("iibbbhhhhii") // CJoustComponent
	w.skip("i")           // CAchievement
	w.each(int(w.u16()), func() { w.skip("h") })
	w.each(int(w.u32()), func() { w.skip("qihhSS") }) // CPrivateFarmComponent
	w.family()
	w.skip("i")    // CDemiGodComponent
	w.skip("bqfi") // CCommerceComponent
	p.Talent = w.talent()
	afterTalent := w.i
	w.each(int(w.u32()), func() { w.skip("ibb") })     // CShapeShiftComponent
	w.each(int(w.u32()), func() { w.skip("ibiiiii") }) // feature 0x395: id, flag, region, x, y, two ints
	w.each(int(w.u32()), func() { w.skip("iq") })
	w.skip("iqqSbi")                              // CRockPaperScissorsComponent
	w.each(int(w.u32()), func() { w.skip("qi") }) // CRegisterComponent
	p.EgoWeapons = w.newEgo()
	w.skip("f") // CMagigraphComponent
	w.each(int(w.u32()), func() { w.skip("if") })
	p.MultiClass = w.multiClass()
	afterArcana := w.i
	if p.MultiClass == nil && p.Talent != nil {
		// A component between them (e.g. an ego weapon jump-table branch not
		// yet mapped) broke the walk; the arcana block is still findable.
		p.MultiClass, afterArcana = scanMultiClass(msg, afterTalent)
	}
	if p.MultiClass != nil {
		// Its own walker: a failure here must not fail the earlier sections.
		tail := &profileWalker{msg: msg, i: afterArcana}
		p.Ogham = tail.ogham(p.MultiClass.CurrentClassId)
		p.ExtraSet = tail.extraSet()
	}
	return p, w.err
}

// history sets what the growth of the base stats depends on besides the level.
func (p *OwnerProfile) history(st StatTable) {
	read := func(id uint16) *uint16 {
		v, ok := st[id]
		if !ok {
			return nil
		}
		n := uint16(v)
		return &n
	}
	p.Age, p.Rebirths, p.MaxLevel = read(StatAge), read(StatRebirths), read(StatMaxLevel)
}

type profileWalker struct {
	msg Message
	i   int
	err error
}

func (w *profileWalker) fail(format string, a ...any) {
	if w.err == nil {
		w.err = fmt.Errorf("0x5209 walker at element %d: %s", w.i, fmt.Sprintf(format, a...))
	}
}

// peek reports the type of the element off ahead of the cursor.
func (w *profileWalker) peek(off int) (MessageElemType, bool) {
	if w.err != nil || w.i+off >= len(w.msg) {
		return 0, false
	}
	return w.msg[w.i+off].Type(), true
}

func (w *profileWalker) peekIs(t MessageElemType) bool {
	got, ok := w.peek(0)
	return ok && got == t
}

// next consumes one element of the wanted type, or records a failure.
func (w *profileWalker) next(want MessageElemType) IMessageElem {
	if w.err != nil {
		return nil
	}
	if w.i >= len(w.msg) {
		w.fail("EOF, want type %d", want)
		return nil
	}
	e := w.msg[w.i]
	if e.Type() != want {
		w.fail("want type %d, got %d", want, e.Type())
		return nil
	}
	w.i++
	return e
}

func (w *profileWalker) u8() uint8 {
	if e := w.next(MessageElemTypeByte); e != nil {
		return e.Data().(uint8)
	}
	return 0
}

func (w *profileWalker) u16() uint16 {
	if e := w.next(MessageElemTypeShort); e != nil {
		return e.Data().(uint16)
	}
	return 0
}

func (w *profileWalker) u32() uint32 {
	if e := w.next(MessageElemTypeInt); e != nil {
		return e.Data().(uint32)
	}
	return 0
}

func (w *profileWalker) u64() uint64 {
	if e := w.next(MessageElemTypeLong); e != nil {
		return e.Data().(uint64)
	}
	return 0
}

func (w *profileWalker) bin() []byte {
	if e := w.next(MessageElemTypeBin); e != nil {
		b, _ := e.Data().([]byte)
		return b
	}
	return nil
}

func (w *profileWalker) str() string {
	if e := w.next(MessageElemTypeString); e != nil {
		s, _ := e.Data().(string)
		return s
	}
	return ""
}

// skip consumes one element per letter: b h i q f S B.
func (w *profileWalker) skip(shape string) {
	for _, c := range shape {
		switch c {
		case 'b':
			w.next(MessageElemTypeByte)
		case 'h':
			w.next(MessageElemTypeShort)
		case 'i':
			w.next(MessageElemTypeInt)
		case 'q':
			w.next(MessageElemTypeLong)
		case 'f':
			w.next(MessageElemTypeFloat)
		case 'S':
			w.next(MessageElemTypeString)
		case 'B':
			w.next(MessageElemTypeBin)
		}
	}
}

// each runs fn count times, stopping on error so a corrupt count cannot spin.
func (w *profileWalker) each(count int, fn func()) {
	for k := 0; k < count && w.err == nil; k++ {
		fn()
	}
}

// zero fails on a nonzero flag: those components have an unmapped branch.
func (w *profileWalker) zero(v uint64, what string) {
	if w.err == nil && v != 0 {
		w.fail("%s flag %d takes an unmapped branch", what, v)
	}
}

func (w *profileWalker) parameter() {
	if dt := w.u8(); w.err == nil && dt != 2 {
		w.fail("CParameter dataType %d != 2", dt)
		return
	}
	w.skip(paramBlock1)
	w.skip(paramBlock2)
	w.skip("h")         // extra Short after the stats (tw166+)
	w.skip("bbbbbbbbb") // CStatusEx2 bits
	w.each(int(w.u32()), func() { w.skip("ifiibfb") })
	w.skip("ffffffff") // feature 0x790
}

// titleMgr sets the titles and, from the title list, the supported race.
func (w *profileWalker) titleMgr(p *OwnerProfile) {
	t := OwnerTitles{TitleId: w.u32()}
	w.skip("q")
	var held uint8
	w.each(int(w.u16()), func() {
		id, state := w.u32(), w.u8()
		w.skip("q")
		if state == 1 {
			held |= supportSide(id)
		}
	})
	listRead := w.err == nil
	t.OptionTitleId = w.u32()
	if listRead {
		race := SupportRaceOf(held, t)
		p.SupportRace, p.SupportHeld = &race, held
	}
	w.skip("ii") // MCDT1, MCDT2 (costume titles)
	if w.err == nil {
		p.Titles = &t
	}
}

// optionWeapon walks COptionWeaponComponent (stardust): grade, current shape, support
// effects (id, level, always level-1), usable shapes, and a list of unknown meaning.
func (w *profileWalker) optionWeapon() *OwnerStardust {
	s := &OwnerStardust{Levels: []uint16{}, Shapes: []uint32{}}
	s.Grade = w.u16()
	w.skip("i")
	inOrder := true
	w.each(int(w.u32()), func() {
		id := w.u16()
		s.Levels = append(s.Levels, w.u16())
		w.skip("h")
		inOrder = inOrder && int(id) == len(s.Levels)
	})
	w.each(int(w.u32()), func() { s.Shapes = append(s.Shapes, w.u32()) })
	w.each(int(w.u32()), func() { w.skip("ih") })
	if w.err != nil || !inOrder {
		return nil
	}
	return s
}

// items walks the item container: Int count then count item records.
func (w *profileWalker) items() {
	w.each(int(w.u32()), w.itemRecord)
}

func (w *profileWalker) itemRecord() {
	w.skip("q")
	if mode := w.u8(); w.err == nil && mode != 2 {
		w.fail("item mode %d != 2", mode)
		return
	}
	info := w.bin()
	if w.err == nil && len(info) < 56 {
		w.fail("item Info is %d bytes, want >= 56", len(info))
		return
	}
	if w.err != nil {
		return
	}
	// A String is inserted before Property for fused items.
	if !w.peekIs(MessageElemTypeBin) {
		w.skip("S")
	}
	w.bin()
	if le.Uint32(info[52:56]) == 0x100 {
		// Legacy spirit weapon block.
		w.skip("S")
		cnt := int(w.u8())
		w.skip("b")
		w.each(cnt, func() { w.skip("bi") })
		w.skip("qqiSS")
	} else {
		w.skip("SS")
	}
	w.each(int(w.u8()), func() { w.bin() }) // ExtraEffect
	if w.u64() != 0 {
		w.skip("S") // quest descriptor
	}
	for w.peekIs(MessageElemTypeString) { // guild item strings
		w.skip("S")
	}
	if w.peekIs(MessageElemTypeInt) {
		w.each(int(w.u32()), func() { w.skip("ii") })
	}
	w.skip("bb")
	if w.peekIs(MessageElemTypeString) {
		w.skip("S") // fusion extra
	}
	if w.peekIs(MessageElemTypeShort) {
		w.each(int(w.u16()), func() { w.skip("Si") }) // related quests
	}
	w.skip("q") // owner
}

// skillMgr returns nil ranks, without failing the walk, on a short record.
func (w *profileWalker) skillMgr() map[uint16]uint8 {
	ranks := map[uint16]uint8{}
	short := false
	w.each(int(w.u16()), func() {
		if b := w.bin(); len(b) >= 5 {
			ranks[le.Uint16(b)] = b[4]
		} else {
			short = true
		}
	})
	if w.err != nil || short {
		ranks = nil
	}
	w.each(int(w.u32()), func() { w.skip("if") })
	w.skip("bi")
	return ranks
}

// Keywords 17398..17401 are stages 1..4; 17402 is not a stage.
func (w *profileWalker) blessing() *uint8 {
	var stage uint8
	w.each(int(w.u16()), func() {
		if id := w.u16(); id >= 17398 && id <= 17401 {
			stage = max(stage, uint8(id-17397))
		}
	})
	if w.err != nil {
		return nil
	}
	return &stage
}

func (w *profileWalker) conditionMgr() []OwnerCondition {
	list := []OwnerCondition{}
	w.each(int(w.u32()), func() {
		c := OwnerCondition{Id: w.u32(), Expiry: w.u64(), Params: w.str()}
		w.skip("qSS") // attacker id, two strings
		list = append(list, c)
	})
	if w.err != nil {
		return nil
	}
	w.skip("q")
	return list
}

// family: a zero family id truncates the rest of the component.
func (w *profileWalker) family() {
	if w.u64() != 0 {
		w.skip("ShhhS")
	}
}

func (w *profileWalker) talent() *OwnerTalent {
	w.skip("h") // selectedTitleId
	t := OwnerTalent{GrandmasterTalentId: w.u8()}
	w.skip("iiiiiiiiiiiiiiiiiiiiiiii") // exp24
	n := int(w.u8())
	t.OwnedTitleIds = make([]uint16, 0, n)
	w.each(n, func() { t.OwnedTitleIds = append(t.OwnedTitleIds, w.u16()) })
	if w.err != nil {
		return nil
	}
	return &t
}

// newEgo returns the weapon list once it is completely read, even if the
// component's tail then fails; nil otherwise, or when a record came empty.
func (w *profileWalker) newEgo() []OwnerEgoWeapon {
	w.skip("hhhhh")
	weapons := []OwnerEgoWeapon{}
	empty := false
	w.each(int(w.u32()), func() {
		if w.u32() == 0 { // nothing follows; all ones otherwise
			empty = true
			return
		}
		e := OwnerEgoWeapon{Type: w.u16()}
		w.skip("hh")
		e.EId = w.u64()
		w.skip("ShiihhhS")
		e.Options = w.str()
		w.skip("hiq")
		weapons = append(weapons, e)
	})
	if w.err != nil || empty {
		weapons = nil
	}
	w.marker(4)
	w.skip("iiii")
	w.marker(4)
	for range 4 {
		w.each(int(w.u32()), func() { w.skip("hfi") })
	}
	w.each(int(w.u32()), func() {
		w.skip("h")
		w.each(int(w.u32()), func() { w.skip("if") })
	})
	switch tag := w.u16(); {
	case w.err != nil || tag == 0xFFFF || tag == 0x0D:
	case tag == 0x00:
		w.skip("ii")
	case tag == 0x08:
		w.skip("f")
	case tag == 0x0B:
		w.skip("b")
	default:
		w.fail("CNewEgoWeaponComponent tag %#x is not modelled", tag)
	}
	return weapons
}

func (w *profileWalker) marker(want uint32) {
	if got := w.u32(); w.err == nil && got != want {
		w.fail("block marker %d != %d", got, want)
	}
}

func (w *profileWalker) multiClass() *OwnerMultiClass {
	mc := OwnerMultiClass{CurrentClassId: w.u16()}
	n := int(w.u32())
	mc.Classes = make([]OwnerClass, 0, min(n, 64))
	w.each(n, func() {
		c := OwnerClass{ClassId: w.u16(), Exp: w.u32(), ArcanaLevel: w.u16()}
		// Client v175 appends an Int; before that a Short or String follows.
		if w.peekIs(MessageElemTypeInt) {
			exp := w.u32()
			c.AwakeningExp = &exp
		}
		mc.Classes = append(mc.Classes, c)
	})
	for range 4 {
		w.skip("SSSSbh")
	}
	if w.err != nil {
		return nil
	}
	return &mc
}

// ogham walks from the end of the arcana block to the rune list and returns
// the runes equipped on classId, or nil if the layout does not match.
func (w *profileWalker) ogham(classId uint16) []OwnerRune {
	if w.u8() != 0 {
		w.skip("qhiiiii")
	}
	w.each(int(w.u16()), func() {
		w.each(int(w.u16()), func() {
			w.skip("h")
			w.each(int(w.u16()), func() { w.skip("h") })
		})
	})
	w.skip("bb")
	w.each(int(w.u16()), func() { w.skip("hbb") })
	w.skip("iqii")
	runes := []OwnerRune{}
	// Clients without ogham send a Byte where this Short count is.
	w.each(int(w.u16()), func() {
		w.skip("h") // owned id
		r := OwnerRune{Kind: w.u16(), Level: w.u16(), Options: []uint32{}}
		for range 3 {
			if o := w.u32(); o != 0 {
				r.Options = append(r.Options, o)
			}
		}
		w.skip("hb")
		r.Slot = w.u16() // 0 = not equipped
		if w.u16() == classId && r.Slot != 0 {
			runes = append(runes, r)
		}
	})
	w.skip("i")
	if w.err != nil {
		return nil
	}
	return runes
}

// scanMultiClass looks for the CMultiClassComponent signature from index
// from: Short, Int count, count x (Short, Int, Short, Int since v175) with
// ascending class ids, then four (S,S,S,S,b,h) groups. It also returns the
// index just past the block.
func scanMultiClass(msg Message, from int) (*OwnerMultiClass, int) {
	for i := from; i < len(msg); i++ {
		w := &profileWalker{msg: msg, i: i}
		mc := w.multiClass()
		if mc == nil || len(mc.Classes) == 0 || len(mc.Classes) > 32 {
			continue
		}
		ok := true
		for k, c := range mc.Classes {
			if c.ClassId == 0 || (k > 0 && c.ClassId <= mc.Classes[k-1].ClassId) {
				ok = false
				break
			}
		}
		if ok {
			return mc, w.i
		}
	}
	return nil, 0
}
