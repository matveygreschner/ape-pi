// Ape-PI's row for Codex on a Mac. Codex gives a plugin no place above its chat box, so this is a small window of its own that
// sits there while Codex is in front, and goes away with it. codex/ape-pi.ts makes a small app of it with osacompile, which every Mac has, and starts that.
// It talks to the hook through files in one folder: ask-<session>.json comes in, answer-<session>.json goes out, settings.json is shared.
ObjC.import('Cocoa')
ObjC.import('CoreGraphics')
ObjC.import('unistd')
ObjC.import('signal')
// For $.exit.
ObjC.import('stdlib')
// The list of windows is a copy that is ours to free, and this bridge frees none by itself: 60 KB a look, several looks a second.
ObjC.bindFunction('CGWindowListCopyWindowInfo', ['id', ['unsigned int', 'unsigned int']])
ObjC.bindFunction('CFRelease', ['void', ['id']])

const CODEX = 'com.openai.codex'
const WIDTH = 736
const SIDEBAR = 260
// From the bottom of Codex's window to just above the chat box of an open chat. A new chat's box is taller and a one-line box lower: the row can be dragged, and stays where it is put.
const ABOVE_CHAT = 118
// As high as the empty strip Codex leaves between an answer and its chat box, so the row at rest covers no text.
const LINE = 36
const PAD = 14
const fm = $.NSFileManager.defaultManager
const app = $.NSApplication.sharedApplication

const read = path => {
  const text = $.NSString.stringWithContentsOfFileEncodingError(path, $.NSUTF8StringEncoding, null)
  try {
    return JSON.parse(text.js)
  } catch (e) {
    return undefined
  }
}
const write = (path, value) => {
  $(JSON.stringify(value)).writeToFileAtomicallyEncodingError(path, true, $.NSUTF8StringEncoding, null)
  fm.setAttributesOfItemAtPathError($({ NSFilePosixPermissions: 0o600 }), path, null)
}
const isAlive = pid => $.kill(pid, 0) === 0

/** The windows macOS lists, front first, that a filter lets through. Asking for this needs no permission. */
const windows = (which, filter) => {
  const all = $.CGWindowListCopyWindowInfo(which, 0)
  if (all.isNil()) return []
  // Often more than a hundred: only those wanted are turned into values.
  const found = ObjC.deepUnwrap(all.filteredArrayUsingPredicate($.NSPredicate.predicateWithFormat(`kCGWindowLayer == 0 AND kCGWindowOwnerPID IN {${filter.join(',')}}`)))
  $.CFRelease(all)
  return found ?? []
}

/** A window someone works in, and not a helper's that is narrow or unseen: the row would follow that one over another app. */
const isBig = w => w.kCGWindowAlpha > 0 && w.kCGWindowBounds.Height > 250 && w.kCGWindowBounds.Width > 300

// Codex's titles for Settings and for a profile ("Name (@name) | ChatGPT"). A chat has its own name there, a new one "ChatGPT".
const NO_CHAT = /^Settings$| \(@[^()\s]+\) \| ChatGPT$/

function run() {
  const env = ObjC.deepUnwrap($.NSProcessInfo.processInfo.environment)
  const { PLUGIN_DATA: dir, APE_PI_LOGO: logoPath, APE_PI_NODE: node, APE_PI_SCRIPT: script } = env
  app.setActivationPolicy($.NSApplicationActivationPolicyAccessory)
  app.finishLaunching

  // What each button does, by its tag. A view is rebuilt whole, and its buttons with it.
  let actions = []
  ObjC.registerSubclass({ name: 'ApePress', methods: {
    'press:': { types: ['void', ['id']], implementation: sender => actions[Number(sender.tag)]?.(sender) },
    'tick:': { types: ['void', ['id']], implementation: () => tick() },
  } })
  // A window with no title bar takes no typing unless it says it does.
  ObjC.registerSubclass({ name: 'ApePanel', superclass: 'NSPanel', methods: { canBecomeKeyWindow: { types: ['bool', []], implementation: () => true } } })
  const target = $.ApePress.alloc.init

  // Nil is $() here. null in place of an object is a wild pointer, and crashes.
  const menu = $.NSMenu.alloc.init
  const holder = $.NSMenuItem.alloc.init
  const edit = $.NSMenu.alloc.initWithTitle('Edit')
  for (const [title, action, key] of [['Undo', 'undo:', 'z'], ['Cut', 'cut:', 'x'], ['Copy', 'copy:', 'c'], ['Paste', 'paste:', 'v'], ['Select All', 'selectAll:', 'a']]) edit.addItemWithTitleActionKeyEquivalent(title, action, key)
  menu.addItem(holder)
  holder.setSubmenu(edit)
  app.setMainMenu(menu)

  // Borderless, and never taking Codex's place as the app in front.
  const panel = $.ApePanel.alloc.initWithContentRectStyleMaskBackingDefer($.NSMakeRect(0, 0, WIDTH, 60), 128, $.NSBackingStoreBuffered, false)
  panel.title = 'Ape-PI'
  panel.level = $.NSFloatingWindowLevel
  panel.opaque = false
  panel.backgroundColor = $.NSColor.clearColor
  panel.hasShadow = true
  panel.hidesOnDeactivate = false
  panel.animationBehavior = $.NSWindowAnimationBehaviorNone
  // A button leaves the keyboard in Codex's chat box. Only a click in a text box takes it.
  panel.becomesKeyOnlyIfNeeded = true
  panel.releasedWhenClosed = false
  panel.movableByWindowBackground = true
  const logo = $.NSImage.alloc.initWithContentsOfFile(logoPath)

  let width = WIDTH
  let height = 60
  let drawn = ''
  let wasAside = false
  let box
  let field
  let rough = ''
  // What was just pressed, said at once: the run behind it takes a second to answer.
  let pending
  // What Improve was pressed with: a draft typed since then is not cleared when that one is done.
  let improved = ''
  // The rewrite as it stands in the box, kept when the box is drawn again or put away.
  let edited
  let shownIn = ''
  // How big the row is while it stands aside.
  let aside = { w: 0, h: 30 }
  let copiedAt = 0
  let draftAt = 0
  let shown
  const settingsPath = `${dir}/settings.json`
  const change = more => write(settingsPath, { ...(read(settingsPath) ?? {}), ...more })

  /** Codex's windows: the ids of those on screen, and how many there are with the hidden ones. One that was closed stays in the list, and looks like one in the Dock. */
  const codexWindows = () => {
    const pids = ObjC.unwrap($.NSRunningApplication.runningApplicationsWithBundleIdentifier(CODEX)).map(a => Number(a.processIdentifier))
    if (pids.length === 0) return { seen: [], total: 0 }
    const all = windows(16, pids)
    const big = all.filter(isBig)
    return { seen: big.filter(w => w.kCGWindowIsOnscreen).map(w => w.kCGWindowNumber), total: big.length }
  }

  /** Codex's note of the open chat, as it stands (codex/ape-pi.ts reads what it says). Read again only when Codex wrote to the file. */
  const notes = `${env.CODEX_HOME || `${env.HOME}/.codex`}/.codex-global-state.sqlite`
  let readAt = -1
  // Nothing until the first answer: that one tells what is there, not that it changed.
  let record
  let reading
  let readAgain = 0
  let lastWindow
  const readRecord = windowId => {
    const changed = lastWindow !== windowId
    // null means wait for a fresh reading. Only an actual failure invalidates the last confirmed pair.
    const recovering = record === null
    lastWindow = windowId
    // The answer is taken at a later look: waiting for it here would hold up whoever is typing.
    if (reading) {
      // A result started under another window may only establish a baseline, never a switch.
      if (reading.windowId !== windowId) reading.crossed = true
      if (reading.task.isRunning) return reading.crossed ? null : record
      if (reading.crossed) {
        reading = undefined
        readAt = -1
        record = null
        return null
      }
      if (Number(reading.task.terminationStatus) === 0) {
        record = $.NSString.alloc.initWithDataEncoding(reading.out.fileHandleForReading.readDataToEndOfFile, $.NSUTF8StringEncoding).js
        readAt = reading.at
      } else {
        // Not known which chat is open: nothing is certain until it can be read.
        record = undefined
        readAgain = Date.now() + 2000
      }
      reading = undefined
    }
    const attributes = fm.attributesOfItemAtPathError(notes, null)
    const at = attributes.isNil() ? 0 : Number(attributes.fileModificationDate.timeIntervalSince1970)
    if (!at) {
      readAt = -1
      record = undefined
      return undefined
    }
    if (at === readAt || Date.now() < readAgain) return record
    // The write may predate the new window even when the read starts on this very tick.
    if (changed || recovering) record = null
    const out = $.NSPipe.pipe
    const task = $.NSTask.alloc.init
    task.launchPath = '/usr/bin/sqlite3'
    task.arguments = $(['-readonly', '-cmd', '.timeout 1000', notes, "select value from settings where key = 'desktop-last-route-v1'"])
    task.standardOutput = out
    task.standardError = $.NSFileHandle.fileHandleWithNullDevice
    task.launch
    reading = { task, out, at, windowId }
    return record
  }

  // There is one note for all windows. It follows the window that comes to the front, except to a new chat nobody used yet: there it still names the last one.
  // So with one window on screen it counts once it changed while that window was alone, or when both are as they were when it last counted.
  let alone
  let isSure = false
  let sure = {}
  let before = ''
  let isFirst = true
  let waitingForChat = false
  const isOneChat = () => {
    const { seen, total } = codexWindows()
    const raw = readRecord(seen.length === 1 ? seen[0] : undefined)
    waitingForChat = raw === null && seen.length === 1 && seen[0] === sure.id
    if (total > 1) isFirst = false
    if (raw == null) {
      alone = undefined
      isSure = false
      if (raw === undefined) sure = {}
      return false
    }
    // The same chat is written in two ways, alone or in a record after a click in the sidebar: only another chat is a change.
    let now = ''
    try {
      const note = JSON.parse(raw)
      now = String(note?.route ?? note ?? '')
    } catch (e) {
      // No note: a new chat.
    }
    if (seen.length === 1) {
      const [id] = seen
      if (id !== alone) isSure = isFirst && total === 1
      else if (now !== before) isSure = true
      if (id === sure.id && now === sure.now) isSure = true
      alone = id
      if (isSure) sure = { id, now }
    } else {
      alone = undefined
      isSure = false
      if (seen.length > 1 && now !== sure.now) sure = {}
    }
    if (seen.length > 0) isFirst = false
    before = now
    return seen.length === 1 && isSure
  }

  /** The row's own box: codex/ape-pi.ts makes the rewrite, and shows it here as it does for a prompt typed in Codex. */
  const improve = () => {
    rough = field.stringValue.js
    // A second press while the first is on its way would be a second rewrite of the same text.
    if (!rough.trim() || pending || isAlive(read(`${dir}/improve.lock`) || 99999999)) return
    pending = { at: Date.now(), said: 'Reading your prompt…' }
    improved = rough
    write(`${dir}/rough.json`, { typed: rough, windows: isOneChat() ? 1 : 2 })
    const task = $.NSTask.alloc.init
    task.launchPath = node
    task.arguments = $(['--no-warnings', script, 'improve'])
    task.environment = $(env)
    task.launch
    soon()
  }

  const draw = (ask, settings, note, waiting, isAside) => {
    const isDark = /Dark/.test(app.effectiveAppearance.name.js)
    const ink = isDark ? $.NSColor.colorWithWhiteAlpha(0.95, 1) : $.NSColor.colorWithWhiteAlpha(0.1, 1)
    const dim = isDark ? $.NSColor.colorWithWhiteAlpha(0.62, 1) : $.NSColor.colorWithWhiteAlpha(0.38, 1)
    // A box that is taken away while it is typed in presses once more, and its number is another button's by then.
    const typing = panel.isKeyWindow ? (box ?? field?.currentEditor) : undefined
    const caret = typing && !typing.isNil() ? typing.selectedRange : undefined
    const wasBox = Boolean(box)
    const wasAsk = shown
    if (field) {
      rough = field.stringValue.js
      field.action = null
    }
    actions = []
    // What was changed in the box is in its file (see step), also when another rewrite or another row was here in between.
    const kept = ask && read(`${dir}/edit-${ask.session}.json`)
    const words = kept?.id === ask?.id && ask ? kept.text : ask?.text
    edited = { id: ask?.id, text: words }
    shown = ask?.id
    shownIn = ask?.session
    box = undefined
    field = undefined
    // A box, not a layer: handing a layer its colour (CGColor) crashes here.
    if (isAside) width = 180
    const root = $.NSBox.alloc.initWithFrame($.NSMakeRect(0, 0, width, 10))
    root.boxType = $.NSBoxCustom
    root.titlePosition = $.NSNoTitle
    root.borderWidth = 0
    root.cornerRadius = 14
    root.contentViewMargins = $.NSMakeSize(0, 0)
    root.fillColor = isDark ? $.NSColor.colorWithWhiteAlpha(0.145, 1) : $.NSColor.colorWithWhiteAlpha(0.97, 1)
    const inner = width - PAD * 2
    const views = []
    let y = PAD
    const put = (view, x, w, h, down = 0) => views.push({ view, x, y: y + down, w, h })
    const text = (said, color, size = 13, isBold = false) => {
      const t = $.NSTextField.wrappingLabelWithString(said)
      t.font = isBold ? $.NSFont.boldSystemFontOfSize(size) : $.NSFont.systemFontOfSize(size)
      t.textColor = color
      t.selectable = false
      return t
    }
    const line = (said, color) => {
      const t = text(said, color)
      const h = Math.ceil(t.cell.cellSizeForBounds($.NSMakeRect(0, 0, inner, 400)).height)
      put(t, PAD, inner, h)
      y += h + 6
    }
    const button = (label, x, does, isPlain = false, isFirst = false) => {
      const b = $.NSButton.buttonWithTitleTargetAction(label, target, 'press:')
      b.tag = actions.push(does) - 1
      b.bordered = !isPlain
      if (isPlain) b.contentTintColor = ink
      if (isFirst) b.bezelColor = $.NSColor.controlAccentColor
      b.sizeToFit
      const w = Math.ceil(b.frame.size.width) + (isPlain ? 8 : 4)
      // A narrow window gets the buttons on two lines.
      if (x > PAD && x + w > width - PAD + 8) {
        x = PAD
        y += 32
      }
      put(b, x, w, 26)
      return x + w + 8
    }

    const finish = h => {
      height = h
      root.setFrameSize($.NSMakeSize(width, height))
      // Cocoa counts from the bottom.
      for (const v of views) {
        v.view.setFrame($.NSMakeRect(v.x, height - v.y - v.h, v.w, v.h))
        root.contentView.addSubview(v.view)
      }
      panel.contentView = root
      // One click in the row is then enough to type.
      const entry = box ?? field
      if (!entry) return
      panel.makeFirstResponder(entry)
      // That selects everything, and the next letter would replace it: the caret goes back where it was.
      if (caret && wasBox === Boolean(box) && (!box || wasAsk === ask.id)) (box ?? field.currentEditor).setSelectedRange(caret)
    }
    const answer = (choice, to) => () => {
      write(`${dir}/answer-${ask.session}.json`, { id: ask.id, choice, to, windows: isOneChat() ? 1 : waitingForChat ? 0 : 2, text: box ? box.string.js : (ask.text ?? '') })
      const said = { send: `Sending to ${ask.session === 'rough' ? ask.where : 'Codex'}…`, original: 'Sending your original…', new: 'Opening a new chat…', push: 'Pushing further…', aim: 'One moment…' }[choice]
      if (said) pending = { at: Date.now(), said, session: ask.session }
      // The keyboard goes back to where the prompt was typed.
      if (app.isActive) front?.activateWithOptions(2)
      soon()
    }

    // Out of the way of a draft: one button that brings the row back. Idle, it is a tab as thin as the empty edge that every page of Codex has.
    if (isAside) {
      const b = button(!ask ? '‹' : ask.status === 'working' ? 'Ape-PI: rewriting…' : 'Ape-PI: rewrite ready', 0, () => {
        isTucked = false
        if (settings.isMini) change({ isMini: false })
        soon()
      }, true)
      root.fillColor = $.NSColor.controlAccentColor
      views[0].view.contentTintColor = $.NSColor.whiteColor
      // On the press (2 is left mouse down): macOS now and then drops the release, and opening it can do no harm.
      views[0].view.sendActionOn(2)
      views[0].view.toolTip = 'Show Ape-PI'
      views[0].view.setAccessibilityLabel(ask ? 'Show the rewrite' : 'Show Ape-PI')
      aside = ask ? { w: b, h: 30 } : { w: 16, h: 56 }
      root.cornerRadius = ask ? 14 : 6
      views[0].view.setFrame($.NSMakeRect(0, 0, aside.w, aside.h))
      root.setFrameSize($.NSMakeSize(aside.w, aside.h))
      root.contentView.addSubview(views[0].view)
      panel.contentView = root
      return
    }

    const picker = (x, down) => {
      const pick = $.NSPopUpButton.alloc.initWithFramePullsDown($.NSMakeRect(0, 0, 88, 26), false)
      const ids = ['off', 'codex', 'claude', 'hide']
      for (const label of ['Off', 'Codex', 'Claude', 'Hide row']) pick.addItemWithTitle(label)
      // A rewrite that is open was made by the AI it names: another pick would only count for the next one.
      pick.enabled = !ask
      pick.selectItemAtIndex(ask ? ids.indexOf(ask.ai.toLowerCase()) : settings.isOff ? 0 : settings.ai === 'claude' ? 2 : 1)
      pick.target = target
      pick.action = 'press:'
      pick.setAccessibilityLabel('Improve with')
      pick.tag = actions.push(sender => {
        const id = ids[Number(sender.indexOfSelectedItem)]
        change(id === 'hide' ? { isMini: true } : id === 'off' ? { isOff: true, generation: $.NSUUID.UUID.UUIDString.js } : { isOff: false, ai: id })
        soon()
      }) - 1
      put(pick, x, 88, 26, down)
    }
    // Puts the row away as the small button, also a rewrite that waits.
    const hide = () => {
      // Over a terminal there is no place to step aside to.
      if (front?.bundleIdentifier.js !== CODEX) return
      button('Hide', width - PAD - 42, () => {
        if (ask) {
          isTucked = true
          // A prompt sent before this press does not bring it back.
          typedAt = Date.now()
        } else change({ isMini: true })
        soon()
      }, true)
    }
    const face = () => {
      if (logo.isNil()) return
      const view = $.NSImageView.imageViewWithImage(logo)
      logo.setTemplate(true)
      view.contentTintColor = ink
      view.toolTip = 'Ape-PI'
      put(view, PAD, 22, 22, 2)
    }

    // At rest, and while the AI works, the row is one line.
    if (!ask || ask.status === 'working') {
      y = (LINE - 26) / 2
      if (note && !ask && !pending) {
        y += 4
        line(note.text, note.isDone ? dim : $.NSColor.systemYellowColor)
      }
      face()
      const x = PAD + 30
      const isBusy = Boolean(ask || pending)
      // Hide has a place of its own here, and is in the menu otherwise: a narrow window needs the room for the box.
      const room = width - PAD - x - (isBusy ? 50 : 0)
      if (isBusy) {
        const t = text(ask ? `${waiting > 1 ? `${waiting - 1} more waiting. ` : ''}${ask.ai} is rewriting your prompt…` : pending.said, dim)
        t.maximumNumberOfLines = 1
        put(t, x, room - 80, 18, 5)
        if (ask) button('Cancel', x + room - 76, answer('discard'))
      } else if (settings.isOff) {
        put(text('Off: prompts go as you type them.', dim), x, room - 96, 18, 5)
        picker(x + room - 88, 0)
      } else {
        field = $.NSTextField.textFieldWithString(rough)
        field.placeholderString = 'Rough prompt'
        field.toolTip = 'Write it roughly, press Improve, and read it before it is sent'
        field.font = $.NSFont.systemFontOfSize(13)
        field.usesSingleLineMode = true
        field.cell.sendsActionOnEndEditing = false
        field.cell.scrollable = true
        field.setAccessibilityLabel('Rough prompt')
        // Enter in the box does what Improve does.
        field.target = target
        field.action = 'press:'
        field.tag = actions.push(improve) - 1
        put(field, x, room - 174, 24, 1)
        button('Improve', x + room - 168, improve)
        picker(x + room - 88, 0)
      }
      if (isBusy) hide()
      finish(y + 26 + (LINE - 26) / 2)
      return
    }

    // A rewrite to read: the name, the AI, and the window's own switch.
    face()
    put(text('Ape-PI', ink, 14, true), PAD + 30, 54, 20, 4)
    put(text('improved with', dim), PAD + 88, 92, 18, 5)
    picker(PAD + 182, 0)
    hide()
    y += 32

    if (waiting > 1) line(`In ${ask.where || 'this chat'}. ${waiting - 1} more waiting.`, dim)
    // With no chat that is certain, the row's own box puts the text in a new one, or in one that is picked.
    const isCopy = ask.session === 'rough' && !ask.where
    if (ask.session === 'rough' && ask.where) line(`Goes to: ${ask.where}`, dim)
    line(`You wrote: ${ask.typed.length > 110 ? `${ask.typed.slice(0, 109)}…` : ask.typed}`, dim)
    if (ask.saw) line(`${ask.ai} used: ${ask.saw}`, dim)
    if (ask.read) line(ask.read, dim)
    if (ask.doubt) line(`Check before sending. ${ask.doubt}`, $.NSColor.systemYellowColor)
    const h = Math.min(180, Math.max(48, Math.ceil(text(words, ink).cell.cellSizeForBounds($.NSMakeRect(0, 0, inner - 30, 4000)).height) + 20))
    const scroll = $.NSScrollView.alloc.initWithFrame($.NSMakeRect(0, 0, inner, h))
    scroll.hasVerticalScroller = true
    scroll.drawsBackground = false
    scroll.borderType = $.NSLineBorder
    box = $.NSTextView.alloc.initWithFrame($.NSMakeRect(0, 0, inner, h))
    box.richText = false
    box.string = words
    box.font = $.NSFont.systemFontOfSize(13)
    box.textColor = ink
    box.insertionPointColor = ink
    box.backgroundColor = $.NSColor.colorWithWhiteAlpha(isDark ? 1 : 0, 0.07)
    box.allowsUndo = true
    // "Smart" quotes and dashes would change a command that is typed here.
    box.automaticQuoteSubstitutionEnabled = false
    box.automaticDashSubstitutionEnabled = false
    box.textContainerInset = $.NSMakeSize(6, 8)
    box.autoresizingMask = $.NSViewWidthSizable
    box.setAccessibilityLabel('The rewritten prompt')
    scroll.documentView = box
    put(scroll, PAD, inner, h)
    y += h + 10
    let x = button(isCopy ? 'Put in a new chat' : ask.session === 'rough' ? `Send to “${ask.where.length > 28 ? `${ask.where.slice(0, 27)}…` : ask.where}”` : 'Send to Codex', PAD, answer(isCopy ? 'new' : 'send'), false, true)
    if (ask.session === 'rough' && ask.chats.length > 0) {
      const other = $.NSPopUpButton.alloc.initWithFramePullsDown($.NSMakeRect(0, 0, 124, 26), true)
      for (const label of [isCopy ? 'Pick a chat…' : 'Another chat…', ...ask.chats.map(c => c.name)]) {
        // A title that is there already would take the other one's place, and every later chat would move up.
        other.addItemWithTitle(`\n${other.numberOfItems}`)
        other.lastItem.title = label
      }
      other.target = target
      other.action = 'press:'
      other.tag = actions.push(sender => {
        const to = ask.chats[Number(sender.indexOfSelectedItem) - 1]
        if (to) answer('aim', to.session)()
      }) - 1
      if (x + 124 > width - PAD + 8) {
        x = PAD
        y += 32
      }
      put(other, x, 124, 26)
      x += 132
    }
    if (ask.canPush) x = button('Push further', x, answer('push'))
    x = button(isCopy ? 'Copy my original' : 'Send my original', x, answer(isCopy ? 'copy-original' : 'original'))
    if (ask.session === 'rough') x = button('Copy', x, answer('copy'))
    button('Discard', x, answer('discard'))
    y += 30
    finish(y + PAD - 6)
  }

  /** Where the window of one app is, from the top left of the screen. */
  const placeOf = pid => {
    const found = windows(17, [pid]).find(isBig)
    return found && { ...found.kCGWindowBounds, title: found.kCGWindowName }
  }

  const hosts = {}
  // Where the row was last set down by this loop.
  let put
  let front
  let lastSeen = Date.now()
  let beats = 0
  const sinceKey = () => Number($.CGEventSourceSecondsSinceLastEventType(0, 10))
  // Codex's chat box grows upward with a draft, and how far is not told to other programs. So the row steps aside while someone types there,
  // and is back when that prompt is sent. Only the time of the last key press is asked for: which key it was is never known here.
  let isTucked = false
  let typedAt = 0
  let frontAt = 0
  let frontPid = 0
  // Where the window under the row was at the last look.
  let placedAt = ''
  let isMoving = false
  // Set only when it is elsewhere: each setting draws the whole window.
  const moveTo = (x, y, w, h) => {
    const now = panel.frame
    if (Math.abs(now.origin.x - x) > 0.5 || Math.abs(now.origin.y - y) > 0.5 || now.size.width !== w || now.size.height !== h) panel.setFrameDisplay($.NSMakeRect(x, y, w, h), true)
  }
  const quit = () => $.exit(0)
  const step = () => {
    isOneChat()

    // The prompts that still wait. One whose hook is gone has nobody to answer.
    const names = (ObjC.deepUnwrap(fm.contentsOfDirectoryAtPathError(dir, null)) ?? []).filter(n => /^ask-[\w-]+\.json$/.test(n))
    const asks = names
      .map(n => ({ n, a: read(`${dir}/${n}`) }))
      .filter(({ n, a }) => {
        if (!a) return false
        if (isAlive(a.pid)) return true
        for (const gone of [n, n.replace('ask-', 'answer-'), n.replace('ask-', 'edit-')]) fm.removeItemAtPathError(`${dir}/${gone}`, null)
        return false
      })
      .map(({ a }) => a)
      .filter(a => read(`${dir}/answer-${a.session}.json`)?.id !== a.id)
      .sort((a, b) => a.at - b.at)
    // Typing in the row can make the row itself the app in front: it stays over the app it was on.
    const now = $.NSWorkspace.sharedWorkspace.frontmostApplication
    if (!now.isNil() && Number(now.processIdentifier) !== Number($.getpid())) front = now
    const pid = front ? Number(front.processIdentifier) : 0
    const isCodex = front?.bundleIdentifier.js === CODEX
    if (pid !== frontPid) {
      frontPid = pid
      frontAt = Date.now()
    }
    const keyAt = Date.now() - sinceKey() * 1000
    // The key that brought Codex to the front is not typing, and neither is one that was pressed in the row.
    if (panel.isKeyWindow) typedAt = Math.max(typedAt, keyAt)
    else if (isCodex && keyAt > frontAt + 300 && keyAt > typedAt + 20) {
      typedAt = keyAt
      isTucked = true
    }
    if ((read(`${dir}/prompt.json`)?.at ?? 0) > typedAt) isTucked = false
    // What is typed in the box outlives the row and the hook's time.
    if (box && box.string.js !== edited?.text) {
      edited = { id: shown, text: box.string.js }
      // Read back by draw, and by codex/ape-pi.ts.
      write(`${dir}/edit-${shownIn}.json`, edited)
    }
    // A prompt is answered over the app it was typed in. One that cannot be traced there (tmux) is answered over the app in front when it came.
    const mine = asks.filter(a => {
      if (a.session === 'rough') return isCodex
      const typedIn = a.from.find(p => {
        const by = $.NSRunningApplication.runningApplicationWithProcessIdentifier(p)
        return !by.isNil() && Number(by.activationPolicy) === 0
      })
      hosts[a.session] ??= typedIn ?? pid
      return hosts[a.session] === pid
    })
    const ask = mine[0]

    const isOpen = Number($.NSRunningApplication.runningApplicationsWithBundleIdentifier(CODEX).count) > 0
    // One from the row's own box is kept for the next row (draft.json).
    if (isOpen || asks.some(a => a.session !== 'rough')) lastSeen = Date.now()
    else if (Date.now() - lastSeen > 5000) quit()
    const settings = read(settingsPath) ?? {}
    if (settings.isTyped && asks.length === 0) quit()
    // Another row took over, or the plugin's folder is gone.
    if (read(`${dir}/row.json`)?.pid !== Number($.getpid())) quit()

    const place = isCodex || ask ? placeOf(pid) : undefined
    // Codex's settings and profile have no chat box. macOS gives a window's title only to a program that may record the screen: without it the row stays, and Hide leaves the thin tab.
    // shortcut: the English title only, until Codex says which page is open.
    if (!place || (isCodex && NO_CHAT.test(place.title ?? ''))) {
      if (panel.isVisible) panel.orderOut($())
      return
    }
    // Codex's window is being moved or sized: the row would trail behind it, over what is next to it. It is back once the window rests.
    const spot = [pid, place.X, place.Y, place.Width, place.Height].join()
    isMoving = spot !== placedAt || (isMoving && Boolean(Number($.NSEvent.pressedMouseButtons) & 1))
    placedAt = spot
    if (isMoving) {
      if (panel.isVisible) panel.orderOut($())
      beats = 9
      return
    }
    const told = read(`${dir}/note.json`)
    const fill = text => {
      rough = text
      if (field) field.stringValue = text
    }
    const inBox = field ? field.stringValue.js : rough
    // Sent or copied: the draft goes, once, and not one typed since. However long ago: left there, it would be sent again.
    if (told?.isDone && told.at !== copiedAt) {
      if (inBox === improved) fill('')
      copiedAt = told.at
    }
    // Nobody answered, or the last row ended: what was written is back in the box, unless something new is there.
    const draft = ask ? undefined : read(`${dir}/draft.json`)
    if (draft && draft.at !== draftAt) {
      if (!inBox || inBox === improved) {
        fill(draft.text)
        draftAt = draft.at
      }
      // Its file stays until it is changed, sent or cleared: Codex may be closed first.
    } else if (draft && inBox !== draft.text) fm.removeItemAtPathError(`${dir}/draft.json`, null)
    const note = told && Date.now() - told.at < 30000 ? told : undefined
    // As wide as Codex's own chat box, which shares the window with the sidebar.
    const left = isCodex && place.Width > 640 ? SIDEBAR : 0
    width = Math.max(420, Math.min(WIDTH, place.Width - left - 32))
    // Answered for: the run said something, shows the next thing, or is gone.
    if (pending && ((note && note.at > pending.at) || ask || Date.now() - pending.at > 25000 || (pending.session && pending.session !== 'rough' && !names.includes(`ask-${pending.session}.json`)))) pending = undefined
    const isAside = isCodex && (isTucked || (settings.isMini && !ask))
    const key = JSON.stringify([width, ask, mine.length, settings, note, app.effectiveAppearance.name.js, isAside, pending?.said])
    // Half a letter (an accent, Japanese) would be lost by drawing the box again.
    const editor = box ?? field?.currentEditor
    if (key !== drawn && !(editor && !editor.isNil() && editor.hasMarkedText)) {
      // A new view is stretched to the window's old size first: the blue tab would flash as big as the row.
      if (isAside !== wasAside && panel.isVisible) panel.orderOut($())
      wasAside = isAside
      panel.movableByWindowBackground = !isAside
      draw(ask, settings, note, mine.length, isAside)
      drawn = key
    }
    const screen = $.NSScreen.screens.objectAtIndex(0).frame.size.height
    if (isAside) {
      // Halfway up the right edge: above a draft, and clear of what other apps and macOS show at the top of the screen.
      put = undefined
      const { w, h } = aside
      moveTo(place.X + place.Width - w - (ask ? 20 : 3), screen - place.Y - (place.Height + h) / 2, w, h)
      if (!panel.isVisible) panel.orderFrontRegardless
      return
    }
    const x = place.X + left + (place.Width - left - width) / 2
    const y = screen - place.Y - place.Height + ABOVE_CHAT
    // Held by the mouse: let it go where it is dragged, and keep the place once it is let go.
    if (Number($.NSEvent.pressedMouseButtons) & 1) return
    const moved = settings.moved ?? { x: 0, y: 0 }
    const at = panel.frame.origin
    if (panel.isVisible && put && (Math.abs(at.x - put.x) > 2 || Math.abs(at.y - put.y) > 2)) {
      moved.x = at.x - x
      moved.y = at.y - y
      change({ moved })
    }
    // Never so far that it cannot be found again.
    const inside = (n, low, high) => Math.max(low, Math.min(n, Math.max(low, high)))
    put = { x: inside(x + moved.x, place.X, place.X + place.Width - width), y: inside(y + moved.y, screen - place.Y - place.Height, screen - place.Y - height) }
    moveTo(put.x, put.y, width, height)
    if (!panel.isVisible) panel.orderFrontRegardless
  }
  /** After the press that asks for it: a button may not be taken away while it is being pressed. */
  const soon = () => {
    beats = 9
    target.performSelectorWithObjectAfterDelay('tick:', $(), 0)
  }
  /** Nothing is pressed or dragged, and the same app is in front: every third look will do. */
  const isQuiet = () => !(Number($.NSEvent.pressedMouseButtons) & 1) && sinceKey() > 0.5 && Number($.NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier) === frontPid
  const tick = () => {
    if (++beats < 3 && isQuiet()) return
    beats = 0
    try {
      step()
    } catch (e) {
      // One bad look must not end the row. The next one is a tenth of a second away.
      write(`${dir}/row-error.json`, { at: Date.now(), text: String(e) })
    }
  }
  $.NSTimer.scheduledTimerWithTimeIntervalTargetSelectorUserInfoRepeats(0.1, target, 'tick:', $(), true)
  tick()
  // Cocoa's own loop: it hands over keys and clicks at once, and frees what each look used.
  app.run
}
