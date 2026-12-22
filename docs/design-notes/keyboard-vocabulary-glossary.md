# Keyboard vocabulary — glossary

The project glossary for the keyboards the studio works with, settled in the
issue #1810 terminology review. This is a glossary, not a spec: it fixes what
each word *means* so specs, code, and UI copy all use them the same way. It
follows Keyman's own vocabulary wherever Keyman has one — in one case our old
usage was the opposite of Keyman's, which is what forced this review.

Sub-glossary: [touch-editor-glossary.md](touch-editor-glossary.md) covers the
key-level touch editor's terms.

---

## The keyboards

**Base keyboard** — Keyman's term, and the only sense this project uses: the
OS layout Keyman Desktop runs on top of, set in Keyman Desktop's
configuration. It supplies the fallback character for every keystroke a
Keyman keyboard doesn't handle, and ideally matches the hardware keyboard
that came with the machine. Never use "base keyboard" for the keyboard a
track starts from — that collision with Keyman's meaning is retired.

**Copied keyboard** — the existing keyboard a Track 1 author starts from
(`instantiateFromBase`). The author *copies* it (Keyman's "copy a project")
to create a new keyboard. In copy: "the keyboard you copied", "copied from
`sil_cameroon_qwerty`". Code identifiers for this concept are the
starting-point family (see below), never `base*`.

**Your keyboard** — the keyboard being designed: the author's output. In
Track 1 it is a **new keyboard**; in Track 2 it is a **new version** of an
existing keyboard. Internally it is the *working copy* — that name is code
only and never appears in the UI.

**Starting point** — the state the working copy was instantiated from. It is
not a fourth keyboard: in Track 1 it is the copied keyboard; in Track 2 it
is the current released version of the same keyboard. Diffs, "what changed"
summaries, and the decision trail are measured against the starting point —
in Track 2 the trail therefore reads "changes since version X", and no
Track 2 surface ever says "base".

## The two tracks

| | Track 1 — **copy** | Track 2 — **update** |
|---|---|---|
| What the author does | Creates a new keyboard from an existing one used as a starting point | Modifies an existing keyboard to update, extend, or improve it |
| Keyboard ID | New, different ID | Same ID |
| What gets submitted | A new keyboard in a new project folder — "Submit new keyboard" | A new version of the existing keyboard, in its existing folder — "Submit new version" |
| Closest Keyman action | Copy a project | Edit the project and bump its version |

Track 2 is **not** "import": in Keyman, import brings an *external* keyboard
in as a new project, which is not what Track 2 does. Output and delivery
copy must state which of the two the author is delivering.

## Keyman's other terms, as we use them

**Keyboard** — one keyboard with its documentation plus its desktop, touch,
and OSK parts. Not a loose synonym for the project.

**Project** — a bundle (`.kpj`) of one or more keyboards and possibly
language models. The `keymanapp/keyboards` folder layout the studio mirrors
is a project.

**Template** — *no such Keyman concept.* Never used for the copied keyboard.
It survives only for pattern/scaffold templates
([making-a-template.md](../archive/making-a-template.md)).

## Rules and layouts

Your keyboard has one set of rules and up to two layouts that feed keystrokes
into them. This is a distinction Keyman Developer doesn't make (see
**Rules**); the reasoning is [ADR 0003](../adr/0003-rules-hardware-layout-touch-layout.md).

**Rules** — the `.kmn` logic: groups, stores, context, deadkeys, and
`platform()` guards. Every keystroke resolves through the rules, whether it
comes from a hardware key or a touch key. Keyman Developer's **Layout** tab is
the `.kmn`: it was named before touch existed and never renamed, and its
visual editor only lays out basic keys — after the first custom rule or
deadkey it can only show the code. Call it **rules** here, never "layout".

**Hardware layout** — what each key of a hardware keyboard produces in each
modifier state, on your keyboard. *Hardware* is the input method (Keyman's
`platform('hardware')`), not the device: a phone or tablet with a Bluetooth
keyboard uses the hardware layout. A key whose output depends on context or a
deadkey is driven by the rules. Never "desktop layout" or "physical layout".

**Touch layout** — the `.keyman-touch-layout` structure (Keyman Developer's
Touch Layout tab): geometry and key ids. Its behaviour resolves through the
rules, under `platform('touch')` where a rule is touch-only; see the
[touch editor glossary](touch-editor-glossary.md).

**Desktop, tablet, phone** — form factors only: Keyman's `platform()` form
factors, and the platforms inside a touch layout. Never used to mean "not
touch".

**OSK** — the on-screen keyboard rendering of a layout (KeymanWeb).

**Starting `.kvks`** — the OSK file of the starting point: the copied
keyboard's `.kvks` in Track 1, the current released `.kvks` in Track 2. The
one `.kvks` producer merges onto it ([ADR 0005](../adr/0005-kvks-single-producer.md),
where it is called "Base").

**Label** — the text a `.kvks` key shows on the OSK. Distinct from what a
click on that key types.

**Decided cell** — a (shift state, virtual key) position of the `.kvks` whose
label the rules or an assignment decide. Every other position keeps what the
starting `.kvks` has.

In code, the hardware layout is spelled `physical*` (`physicalLayout`,
`PhysicalLayoutValue`), and the persisted values `"physical"` (modality),
`"physical-layout"` (decision id) and `"physical-suggested"` are kept
deliberately — like the decision id `base-keyboard`, they are wire names, not
user-facing terms. The rules are the `.kmn` source and its `KeyboardIR`.

## Retired and restricted terms

| Term | Status |
|---|---|
| "physical keyboard / physical layout" (user-facing) | Retired. Say **base keyboard** for the OS layout, **hardware layout** for your keyboard's key map on a hardware keyboard. "Physical layout" also means the ANSI/ISO/JIS key shape, a third sense. |
| "host layout", "underlying keyboard/layout" | Retired user-facing synonyms for the base keyboard. |
| "hardware layout" (for the base keyboard) | Retired in that sense. The phrase now has one meaning: your keyboard's **hardware layout** (above). |
| "desktop layout" | Retired. Say **hardware layout**; "desktop" is a form factor, and a phone with a Bluetooth keyboard uses the hardware layout too. |
| "layout" (for the `.kmn`, after Keyman Developer's Layout tab) | Say **rules**. "Layout" is kept for key arrangements: the hardware layout and the touch layout. |
| "dead key" (for a touch key with no output) | Retired in that sense. "Dead key" means only what Keyman and the OS mean: a key that changes the next keystroke (strategy S-02; `dk()` in the rules). An inert key is a **blank key** or **spacer key**; a pressable key with no or the wrong effect is a **misleading key** ([touch editor glossary](touch-editor-glossary.md)). |
| "base layout" | Retired; it appeared beside "base keyboard" for two different concepts. |
| "base `.kvks`", "shipped `.kvks`" | Retired. Say **starting `.kvks`**; "base" belongs to the base keyboard. ADR 0005's "Base" is this term. |
| "keycap text" (for a `.kvks` key) | Say **label**. |
| "source keyboard" | Retired in UI copy; the copied keyboard / starting point names above apply. |
| "template" (for a keyboard) | Retired — see **Template** above. |
| "working copy" | Code only, never user-facing. The UI says "your keyboard". |
| `baseIr` / `baseVfs` / `baseKeyboard`, `host*` (code) | Legacy spellings of the starting-point and base-keyboard concepts; renamed to the starting-point / base families in the #1810 identifier pass. The concepts they name are the ones defined here. |
| "chained deadkeys" (unqualified, for a mechanism) | Restricted. It is the name of strategy slot **S-06** only. For a mechanism, use the sense names in spec 007 §7.3: **family selection** (rule 6), **pending-letter** (rule 8), **two-trigger chain** (library pattern). Never infer chaining from the S-06 label. |

## Rules that follow from the glossary

- A spec draft must pass a terminology check against this glossary before
  `/speckit-plan`.
- A message id is a permanent handle (spec 046): rewording a catalog string
  to these terms keeps its id; only a change of *meaning* — such as "base
  keyboard" changing referent — justifies a new id, and then it is required.
- The decision trail and carve/mechanism summaries are worded against the
  **starting point**, so Track 2 never says "base".
- Each term is defined in exactly one place. A sub-glossary defines only its
  own feature's terms and links here for any term this glossary owns, adding
  only what is specific to its feature; this glossary hands a term to a
  sub-glossary by linking to it (as **Touch layout** does).
