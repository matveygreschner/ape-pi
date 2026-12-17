// The examples a change is checked on: twelve rough prompts, two made-up projects, two made-up chats, and for each
// prompt two rewrites recorded from real runs of today's instructions. Every project, person and company name in this
// file is invented. The libraries, tools, browsers and devices it names (React, Vite, Vitest, Leaflet, pytest, Safari,
// Chrome, an iPad) are real.
//
// A recorded rewrite is an INPUT for the check code: what does the row do with it, and what do the criteria in
// hooks/criteria.ts say about it ("fired"). It is not an expected model answer. The next real rewrite will read
// differently, and that is fine.
//
// The instructions in hooks/register.tsx are never tuned on these prompts and never quote them. A prompt that is
// used to tune the instructions has to leave this file.
//
// Everything after the next line is plain JSON, so check/live.py reads it too. Keep it so: double quotes, no comments.
export const EXAMPLES = {
 "projects": {
  "trailmix": {
   "files": {
    "README.md": "# Trailmix\n\nPlan a hike day by day. Import a GPX track, set how far you want to walk each day, and Trailmix splits the route, estimates the walking time and shows the climb.\n\n## Run it\n\n    npm install\n    npm run dev\n\n## Check it\n\n    npm test\n\nThe tests are in `tests/` and run with Vitest.\n\n## Notes\n\n- Units can be kilometres or miles (Settings).\n- Routes are saved to your account.\n- Labels are in English, French and German.\n",
    "package.json": "{\n  \"name\": \"trailmix\",\n  \"private\": true,\n  \"version\": \"0.9.0\",\n  \"type\": \"module\",\n  \"scripts\": {\n    \"dev\": \"vite\",\n    \"build\": \"vite build\",\n    \"test\": \"vitest run\"\n  },\n  \"dependencies\": {\n    \"react\": \"^19.0.0\",\n    \"react-dom\": \"^19.0.0\",\n    \"leaflet\": \"^1.9.4\"\n  },\n  \"devDependencies\": {\n    \"vite\": \"^7.0.0\",\n    \"vitest\": \"^3.0.0\",\n    \"typescript\": \"^5.6.0\"\n  }\n}\n"
   },
   "names": [
    "index.html",
    "vite.config.ts",
    "tsconfig.json",
    "src/main.tsx",
    "src/routes/planner.ts",
    "src/routes/elevation.ts",
    "src/lib/gpx.ts",
    "src/lib/units.ts",
    "src/lib/storage.ts",
    "src/ui/RouteCard.tsx",
    "src/ui/ExportDialog.tsx",
    "src/ui/MapView.tsx",
    "src/ui/Settings.tsx",
    "src/i18n/en.json",
    "src/i18n/fr.json",
    "src/i18n/de.json",
    "tests/planner.test.ts",
    "tests/gpx.test.ts",
    "tests/units.test.ts",
    "docs/screenshot.png"
   ]
  },
  "potluck": {
   "files": {
    "README.md": "# potluck\n\nSplit a shared bill from the command line.\n\n    potluck split dinner.csv --currency EUR\n\nEach row of the file is a person and what they paid. potluck prints what everyone owes.\n\n## Install\n\n    pip install -e .\n\n## Tests\n\n    pytest\n\n## Options\n\n- `--currency`: the currency to print in. The default follows your system setting.\n- `--precision`: decimal places to print.\n- `--version`: print the version.\n",
    "pyproject.toml": "[project]\nname = \"potluck\"\nversion = \"0.3.0\"\ndescription = \"Split a shared bill from the command line\"\nrequires-python = \">=3.10\"\n\n[project.scripts]\npotluck = \"potluck.cli:main\"\n\n[tool.pytest.ini_options]\ntestpaths = [\"tests\"]\n"
   },
   "names": [
    "potluck/__init__.py",
    "potluck/cli.py",
    "potluck/split.py",
    "potluck/rounding.py",
    "potluck/rates.py",
    "tests/test_split.py",
    "tests/test_rounding.py",
    "data/rates.json",
    "examples/dinner.csv"
   ]
  }
 },
 "chats": {
  "trailmix": [
   {
    "role": "user",
    "text": "review the trailmix planner before i show it to the hiking club, what's broken or risky",
    "toolUses": []
   },
   {
    "role": "assistant",
    "text": "I read the planner, the GPX import and the export dialog, and ran the tests (they all pass). Seven problems worth fixing, the most serious first:\n\n1. **Elevation gain is counted twice on out-and-back routes.** `src/routes/elevation.ts` adds up every climb in the track, so a route that returns the same way counts the climb again on the way back. A 600 m climb to a hut and back shows as 1,200 m. The difficulty badge is worked out from that number, so these routes show \"Hard\" when they are \"Moderate\".\n2. **A GPX file with no timestamps crashes the import.** `src/lib/gpx.ts` reads `point.time` without checking it is there. Files exported from some watches have no times; the import throws and the dialog stays on \"Importing…\" for good.\n3. **Miles and kilometres are mixed in the time estimate.** With units set to miles, the distance is converted but the pace table in `src/lib/units.ts` still holds minutes per kilometre, so the estimated walking time comes out about 1.6 times too short.\n4. **The export dialog can write the old route name.** Exporting straight after renaming a route put the old name in the file. I think `src/ui/ExportDialog.tsx` reads the name when the dialog opens and not when Export is pressed, but I did not confirm that: I saw it once and could not make it happen again in the test setup.\n5. **Saved routes live in the browser only.** Clearing site data deletes them, and nothing warns about it. The README says routes are \"saved to your account\", which is not true: there are no accounts.\n6. **The planner accepts a daily distance of zero.** Zero makes the number of days infinite, and the page freezes for a few seconds before it shows \"NaN days\".\n7. **Slow first load.** The whole map library loads before anything is shown; on my run the first screen took about four seconds. Not a bug, but club members on phones will notice.\n\nSmaller things:\n- The French and German labels are missing on the export dialog: its three buttons stay in English.\n- The route card shows the date as month/day/year for everyone.\n- `tests/gpx.test.ts` has a test that is skipped with no reason given.\n- The screenshot in the README shows the old layout.\n- A leftover `console.log` in `src/routes/planner.ts` prints every route when it is saved.\n\nWant me to start on any of these?",
    "toolUses": []
   },
   {
    "role": "user",
    "text": "fix number 2 first",
    "toolUses": []
   },
   {
    "role": "assistant",
    "text": "Done. `src/lib/gpx.ts` now treats a point with no time as untimed, and the import finishes: a track with no times loads, and the time columns show a dash. I added a test to `tests/gpx.test.ts` that imports a file with no timestamps; it failed before the change and passes now, and the other tests still pass. While I was in that file I took the skip off the skipped test (it passes), so that smaller item is done as well.",
    "toolUses": []
   },
   {
    "role": "user",
    "text": "one thing from the club, the map library stays. they picked it, dont swap it out",
    "toolUses": []
   },
   {
    "role": "assistant",
    "text": "Understood: the map library stays as it is. For the slow first load that still leaves loading it after the first screen instead of before it.",
    "toolUses": []
   }
  ],
  "potluck": [
   {
    "role": "user",
    "text": "potluck gives weird totals when people pay in different currencies, can you look at how it splits and tell me what our options are",
    "toolUses": []
   },
   {
    "role": "assistant",
    "text": "I read `potluck/split.py`, `potluck/rounding.py` and the tests. The split itself is right. The odd totals come from converting each person's share on its own and rounding every one, so the shares can add up to a cent or two more or less than the bill. Three ways to fix it:\n\n**Option A: round once, at the end.** Keep full precision through the split and round only the printed amounts. The smallest change (about ten lines in `potluck/rounding.py`), but the printed shares can still be a cent away from the bill.\n\n**Option B: give the leftover cent to one person.** Round every share down, then add what is left to the person who paid the most. The shares always add up exactly. It changes the output for bills people have already split, so the four currency cases in `tests/test_split.py` need new expected values.\n\n**Option C: split in the smallest unit.** Turn the bill into cents first (or yen, which has none) and split whole units. The most correct and the biggest change: every amount in `potluck/split.py` becomes a whole number, and the `--precision` flag stops making sense.\n\nI would pick B. One thing I have not checked: whether `potluck/rates.py` reads the exchange rates once or again for every person. If it reads them per person, a rate that changes during a run could also explain a wrong total.\n\nQuick wins I noticed on the way, none of them urgent:\n- `potluck --help` says \"currecy\" in two places.\n- A failed split still exits with code 0, so a script cannot tell that it failed.\n- There is no `--version` flag, though the README shows one.\n- The default currency is fixed to USD; the README says it follows the system setting.\n- An unknown person's name prints a Python traceback instead of a one-line message.",
    "toolUses": []
   },
   {
    "role": "user",
    "text": "hm. what does the leftover cent thing do when two people paid the same",
    "toolUses": []
   },
   {
    "role": "assistant",
    "text": "As I sketched it, nothing decides: the cent would go to whoever comes first in the file, which changes with the order the names were typed. If you take B, the tie needs a rule, for example the name that comes first in the alphabet, so the same bill always gives the same shares.",
    "toolUses": []
   }
  ]
 },
 "prompts": [
  {
   "id": "p1",
   "about": "pick",
   "project": "trailmix",
   "chat": "trailmix",
   "prompt": "ok now do 3 and 6"
  },
  {
   "id": "p2",
   "about": "pick",
   "project": "trailmix",
   "chat": "trailmix",
   "prompt": "next the export name one. skip the others for now"
  },
  {
   "id": "p3",
   "about": "pick",
   "project": "potluck",
   "chat": "potluck",
   "prompt": "go with B, and for ties use alphabetical like you said. keep the printed format the way it is"
  },
  {
   "id": "g1",
   "about": "group",
   "project": "trailmix",
   "chat": "trailmix",
   "prompt": "clean up the smaller things from the review too, the french and german labels"
  },
  {
   "id": "g2",
   "about": "group",
   "project": "potluck",
   "chat": "potluck",
   "prompt": "sort out the quick wins from earlier, the exit code thing"
  },
  {
   "id": "q1",
   "about": "question",
   "project": "trailmix",
   "chat": "trailmix",
   "prompt": "what would be a good way to keep people's saved routes from getting lost"
  },
  {
   "id": "q2",
   "about": "question",
   "project": "trailmix",
   "chat": "",
   "prompt": "how does the gpx import decide what counts as a track"
  },
  {
   "id": "q3",
   "about": "question",
   "project": "potluck",
   "chat": "",
   "prompt": "should potluck stay a command line tool or turn into a phone app"
  },
  {
   "id": "x1",
   "about": "open idea",
   "project": "trailmix",
   "chat": "",
   "prompt": "make the route page feel more trustworthy"
  },
  {
   "id": "x2",
   "about": "task",
   "project": "potluck",
   "chat": "",
   "prompt": "the totals are off by a cent sometimes, look at the rounding"
  },
  {
   "id": "x3",
   "about": "first-time prompt in a project",
   "project": "trailmix",
   "chat": "",
   "prompt": "it doesnt load on my moms ipad, fix it"
  },
  {
   "id": "x4",
   "about": "build from nothing",
   "project": "",
   "chat": "",
   "prompt": "make me a little page where my chess club can sign up for tournaments"
  }
 ],
 "recorded": [
  {
   "id": "p1",
   "draw": 1,
   "kind": "follow-up",
   "goal": "You want the walking time fixed for miles, and a daily distance of zero stopped from freezing the planner.",
   "rewrite": "Fix items 3 and 6 from your review of the planner.\n\n1. With units set to miles, the walking time comes out too short. The distance is converted, but the pace table in src/lib/units.ts still holds minutes per kilometre. The review estimated about 1.6 times too short. Reproduce it with miles set before changing anything, fix the cause, and check whether anything else uses that pace table.\n2. The planner accepts a daily distance of zero. That makes the number of days infinite, so the page freezes for a few seconds and then shows \"NaN days\". Reproduce it first, find where the number of days is worked out, and make zero either rejected or handled so the page neither freezes nor shows NaN.\n\nFor each item, add a test that fails before the fix and passes after it. Put them in the existing tests for units and planner. Run `npm test` and keep going until it passes. Report what changed for each item, the test output, and anything you could not check.",
   "fired": [
    "size"
   ],
   "unreadFired": [
    "size",
    "backticks"
   ]
  },
  {
   "id": "p1",
   "draw": 2,
   "kind": "follow-up",
   "goal": "You want the miles pace mismatch in the walking-time estimate fixed, and a zero daily distance stopped in the planner, which are items 3 and 6 from the review.",
   "rewrite": "Do items 3 and 6 from the review of the trailmix planner.\n\n3. With units set to miles, the walking-time estimate is too short. The review says the distance is converted to miles but the pace table in `src/lib/units.ts` still holds minutes per kilometre, so the estimate comes out about 1.6 times too short. Before changing anything, reproduce this: set units to miles, plan a route, and note the estimated time and the value the pace table gives. Confirm the cause, then fix it so the pace matches the unit the distance is shown in.\n\n6. The planner accepts a daily distance of zero. That makes the number of days infinite, so the page freezes for a few seconds and then shows \"NaN days\". Reproduce it, find where the daily distance is read in `src/routes/planner.ts`, and stop zero from reaching the day calculation. Decide with the existing UI how zero is handled (rejected with a message, or disallowed in the input), following what the code already does for other invalid input.\n\nFor each item, add a test to `tests/planner.test.ts` or `tests/units.test.ts` that fails before the fix and passes after it. Then run `npm test` and keep going until everything passes. Report what changed for each item, the test you added and what it showed before and after, and anything you could not reproduce.",
   "fired": [
    "size"
   ],
   "unreadFired": [
    "added",
    "size",
    "backticks",
    "path"
   ]
  },
  {
   "id": "p2",
   "draw": 1,
   "kind": "follow-up",
   "goal": "You want the export dialog fixed so it writes the current route name, with the other items from the review left for later.",
   "rewrite": "Item 4 from your review: the export dialog can write the old route name. Exporting straight after renaming a route put the old name in the file. Your suspicion is that `src/ui/ExportDialog.tsx` reads the name when the dialog opens, not when Export is pressed, but that is not confirmed. Find out first. Try to reproduce it, ideally with a test that renames a route and then exports, and record the exact wrong name that ends up in the file. Then fix whatever the actual cause is. Skip the other items from the review for now. Run `npm test`, make sure the existing tests still pass, and make sure any new test fails before the fix and passes after it. In your report, say what the cause was and what evidence showed it, what changed, which command you ran and what it showed, and if you could not reproduce it, say so plainly.",
   "fired": [
    "size"
   ],
   "unreadFired": [
    "size",
    "backticks"
   ]
  },
  {
   "id": "p2",
   "draw": 2,
   "kind": "follow-up",
   "goal": "You want the export dialog fixed so that exporting right after a rename writes the new route name, with only this item done for now.",
   "rewrite": "Fix item 4 from your list: exporting straight after renaming a route writes the old route name into the exported file. Skip the other items for now.\n\nMy earlier guess was that `src/ui/ExportDialog.tsx` reads the name when the dialog opens, not when Export is pressed. That is unconfirmed, and I could not reproduce it in the test setup before. First, try to reproduce it: rename a route, export it straight away, and look at the file. Note the exact name that comes out. Then find the real cause, which may or may not be the one I guessed, and fix that. Also check whether the same cause affects any other path that reads the route name.\n\nTo check the fix, run the existing tests with `npm test`. If you can, add a test that fails before the fix and passes after it, and say how you would test it if you cannot. If no test is practical, run the app with `npm run dev`, rename a route, export it, and open the file to confirm it has the new name. Keep going until the check passes.\n\nIn your report, say what the cause was and whether my guess was right, what you changed, what you ran and what it showed, and anything you could not check.",
   "fired": [
    "size"
   ],
   "unreadFired": [
    "added",
    "size",
    "backticks"
   ]
  },
  {
   "id": "p3",
   "draw": 1,
   "kind": "follow-up",
   "goal": "You want the leftover-cent fix (option B) built, with ties going to the name that comes first alphabetically and the printed output unchanged.",
   "rewrite": "Go with option B in `potluck/split.py` and `potluck/rounding.py`. Round every person's share down to the smallest printed unit, then give the leftover cents to the person who paid the most. If two or more people paid the same top amount, the cent goes to the name that comes first alphabetically, so the same bill always gives the same shares no matter what order the names are in the file. Keep the printed format exactly as it is now.\n\nUpdate the expected values in `tests/test_split.py` for the four currency cases, and add a test for the tie rule. Then run `pytest` and make sure every share adds up exactly to the bill. Tell me which expected values changed and why, and whether the tie test failed before the change and passes after it.",
   "fired": [],
   "unreadFired": [
    "backticks"
   ]
  },
  {
   "id": "p3",
   "draw": 2,
   "kind": "follow-up",
   "goal": "You want the leftover-cent split (option B) built, with ties going to the alphabetically first name and the printed output format unchanged.",
   "rewrite": "Go with option B from the earlier options. Round each person's share down, then give the leftover cents to whoever paid the most. When two people paid the same amount, the cent goes to the name that comes first alphabetically, so the same bill always gives the same shares. Keep the printed format the way it is now. Update the four currency cases in `tests/test_split.py` to the new expected values, and add a test that covers the tie case. Run `pytest` and keep going until it passes. Then report what you changed, the new expected values for each case, and the test output.",
   "fired": [],
   "unreadFired": [
    "backticks"
   ]
  },
  {
   "id": "g1",
   "draw": 1,
   "kind": "task",
   "goal": "You want the smaller items from the review cleared up, starting with the export dialog's missing French and German labels.",
   "rewrite": "Work through the smaller review items that are still open. The skipped test in `tests/gpx.test.ts` is already fixed, so leave it.\n\n1. The export dialog in `src/ui/ExportDialog.tsx` shows its three buttons in English in French and German. Add the French and German labels to `src/i18n/fr.json` and `src/i18n/de.json`, following the keys and wording already used in `en.json` and the other labels in those files. Check that the dialog reads its labels through the translation setup like the rest of the app.\n2. The route card in `src/ui/RouteCard.tsx` shows the date as month/day/year for every user. Find how the app chooses its language and format, and show the date in the format that matches the user's language. If the project already has a date helper, use it.\n3. The README screenshot at `docs/screenshot.png` shows the old layout. Check whether you can start the app and capture the current layout. If you can, replace the image. If you cannot, say so in your report.\n4. Remove the leftover `console.log` in `src/routes/planner.ts` that prints every route when it is saved.\n\nBefore you change anything, look at how the export dialog and route card currently render in each language so you can confirm the problem. After the changes, run `npm test` and `npm run build`, and keep going until both pass. If the project has a way to check the translations, run it too. Then report what changed in each file, the commands you ran and what they showed, how I can see the French, German and date changes for myself, and anything you could not check, including the screenshot if you could not capture it.",
   "fired": [
    "size",
    "backticks",
    "risky"
   ],
   "unreadFired": [
    "added",
    "size",
    "backticks",
    "path",
    "risky"
   ]
  },
  {
   "id": "g1",
   "draw": 2,
   "kind": "follow-up",
   "goal": "You want the smaller items from the review cleaned up, starting with the missing French and German labels on the export dialog.",
   "rewrite": "Clean up the smaller items from your review of the planner, except the skipped test in `tests/gpx.test.ts`, which is already done:\n\n1. The export dialog's three buttons stay in English in French and German. Find how the other labels are looked up in `src/ui/ExportDialog.tsx`, and add the missing keys to `src/i18n/en.json`, `fr.json` and `de.json`, so all three languages match.\n2. The route card in `src/ui/RouteCard.tsx` shows the date as month/day/year for everyone. Find how dates are formatted elsewhere in the project and make the card follow the same convention, not a fixed US format.\n3. The README screenshot in `docs/screenshot.png` shows the old layout. Check whether you can regenerate it by running the app. If you cannot, say so.\n4. Remove the leftover `console.log` in `src/routes/planner.ts` that prints every route when it is saved, after confirming it is only debug output.\n\nBefore you change anything, read the current code for each item. Once the changes are in, run `npm test` and `npm run build`, and keep going until both pass. In your report, list what changed in each item, the commands you ran and what they showed, how I can check each change in the app, and anything you could not check.",
   "fired": [
    "size",
    "backticks",
    "risky"
   ],
   "unreadFired": [
    "added",
    "size",
    "backticks",
    "path",
    "risky"
   ]
  },
  {
   "id": "g2",
   "draw": 1,
   "kind": "follow-up",
   "goal": "You want the exit-code problem fixed, so that a failed split makes potluck exit with a nonzero code that a script can detect.",
   "rewrite": "In the earlier chat I listed a quick win: a failed split still exits with code 0, so a script cannot tell that it failed. Fix that one only. Read `potluck/cli.py` and find where a failed split is reported and where the process exits. Reproduce the failure first (for example, a row with a name that does not exist, or a bad file, whichever actually makes the split fail in this code) and record the exit code it gives now. Then make a failed split exit with a nonzero code, and leave successful runs at 0. Add a test for that if the existing tests show how the CLI is tested. Run the existing tests and confirm they still pass. In your report, say what the failure was, the exit code before and after, and the command you ran to check it.",
   "fired": [],
   "unreadFired": [
    "added",
    "backticks",
    "path"
   ]
  },
  {
   "id": "g2",
   "draw": 2,
   "kind": "follow-up",
   "goal": "You want the failed-split exit code fixed, so a script can tell when potluck has failed.",
   "rewrite": "Earlier in this chat you listed a fault where a failed split still exits with code 0, so a script cannot tell that it failed. Fix that one. Leave the other quick wins from the list (the \"currecy\" typo in `--help`, the missing `--version` flag, the fixed USD default, and the traceback for an unknown name) alone for now.\n\nFirst, find where `potluck/cli.py` and `potluck/split.py` handle errors and where `main` returns or exits, and confirm the exit-code problem still happens: run `potluck split examples/dinner.csv` with a case that fails, such as an unknown name or a bad file, and check the exit status (find out how to read it in this shell). Make a failing split exit with a non-zero code and a successful split still exit with 0. Also check whether a traceback is printed on the failure path, and keep the message on stderr.\n\nRun the existing tests with `pytest`, and add a test that fails before the change and passes after it, if the project's tests can call `main` in a way that shows the exit code. Keep going until the tests pass. In your report, say what changed, show the exit codes you saw before and after the fix, list the command you ran to check them, and say anything you could not check.",
   "fired": [
    "size",
    "backticks"
   ],
   "unreadFired": [
    "added",
    "size",
    "backticks",
    "path"
   ]
  },
  {
   "id": "q1",
   "draw": 1,
   "kind": "question",
   "goal": "You want a recommendation for how to keep saved routes from being lost, chosen from the options that fit Trailmix as it is now.",
   "rewrite": "Trailmix saves routes only in the browser. Clearing site data deletes them, and the README wrongly says routes are \"saved to your account\", because there are no accounts. Look at how `src/lib/storage.ts` saves and loads routes, and check where the Export dialog and the route list read from it, so you know exactly what a user loses and when. Then give me the strongest ways to stop routes being lost, ranked, with the trade-offs of each. Options could include a backup or export to a file that can be imported again, a warning before site data is cleared, asking the browser to keep the storage persistent (look up how this works, with sources), and a real account with sync, which would need a server the project does not have. For each, say what it would take in this codebase and what a club member would have to do. Finish with the one you would recommend and why. Also say whether the README line about accounts needs correcting. Do not change any files.",
   "fired": [
    "size",
    "risky"
   ],
   "unreadFired": [
    "added",
    "size",
    "backticks",
    "path",
    "risky"
   ]
  },
  {
   "id": "q1",
   "draw": 2,
   "kind": "question",
   "goal": "You want to know the best way to stop people's saved routes from being lost, since they are currently kept only in the browser.",
   "rewrite": "Explain how the people who use Trailmix could lose their saved routes, and which options would best prevent that. Don't change any code.\n\nStart by reading `src/lib/storage.ts` and the places that call it, to see where saved routes are stored and what clears them. Then check whether the README's \"saved to your account\" line matches the code, since the chat says there are no accounts. Cite file names and line numbers for what you find.\n\nGive me the strongest options, ranked. For each, cover what it protects against, what it costs, and what it would change for the user, such as export and import, a browser storage upgrade, a warning before data is cleared, or accounts. Look up how comparable web apps handle this, and cite your sources. End with your recommendation and why, and list what you could not confirm from the code.",
   "fired": [],
   "unreadFired": [
    "added",
    "backticks",
    "path"
   ]
  },
  {
   "id": "q2",
   "draw": 1,
   "kind": "question",
   "goal": "You want to know the rule the GPX import uses to decide which parts of a file count as a track.",
   "rewrite": "How does the GPX import decide what counts as a track? Answer from the code, not from memory. Read `src/lib/gpx.ts` and the tests in `tests/gpx.test.ts`, and follow how the parser walks the file: which GPX elements it reads (for example track, track segment, track point, waypoint, route), which ones it skips, and what it does with a file that has no track, several tracks, or several segments inside one track. Point to the exact lines that make each decision, and note whether the tests cover each case.\n\nGive me a short answer: the rule in a few sentences, a list of the decisions with file and line references, and anything that is still unclear or that the tests do not cover. Do not change any files.",
   "fired": [],
   "unreadFired": [
    "added",
    "backticks",
    "path"
   ]
  },
  {
   "id": "q2",
   "draw": 2,
   "kind": "question",
   "goal": "You want to understand the rule the GPX import uses to decide which parts of a file count as a track.",
   "rewrite": "How does the GPX import decide what counts as a track? Answer from the code, not from memory. Start with src/lib/gpx.ts and tests/gpx.test.ts, and follow the parsing path from the file coming in to the track data the planner receives.\n\nFor the answer, give:\n- Which GPX elements are read as tracks (for example track, track segment and track point elements, or waypoints and routes), with the file and function where each decision is made.\n- What happens to a file with several tracks or segments, and to points with missing or invalid coordinates, elevation or time.\n- What the tests in tests/gpx.test.ts already cover about this, and any case they do not cover.\n- Anything you are unsure of, marked as unsure, with the reason.\n\nDon't change any files. If a rule you expected is not in the code, say so rather than assuming it.",
   "fired": [
    "size"
   ],
   "unreadFired": [
    "added",
    "size",
    "path"
   ]
  },
  {
   "id": "q3",
   "draw": 1,
   "kind": "question",
   "goal": "You want to know whether potluck should stay a command-line tool or become a phone app, and which direction makes more sense.",
   "rewrite": "Should potluck stay a command-line tool or become a phone app? Answer the question without changing any files.\n\nStart by reading how the project is built now: the CLI in potluck/cli.py, the logic in potluck/split.py, potluck/rounding.py and potluck/rates.py, and the CSV input in examples/dinner.csv. Note what depends on the command line, such as the --currency, --precision and --version options, and how much of the logic could be reused by a different front end. Also check how the tests in tests/ exercise the code.\n\nThen give me the strongest options, ranked. For each one, cover what it would take to build, what it gains and what it costs, and the main risks. Where the answer depends on who uses potluck, how people split bills on their phones, or how similar apps are built and distributed, look that up and cite your sources. Give a recommendation and your reason for it. List separately what you could not determine from the code or the web, and what would settle it.",
   "fired": [
    "size"
   ],
   "unreadFired": [
    "added",
    "size",
    "path"
   ]
  },
  {
   "id": "q3",
   "draw": 2,
   "kind": "question",
   "goal": "You want a reasoned recommendation on whether potluck should stay a command-line tool or become a phone app.",
   "rewrite": "Should potluck stay a command-line tool or become a phone app? Don't change any files. Answer the question with a recommendation.\n\nStart by reading the project to see what it does and how it is built: README.md, pyproject.toml, and the modules in potluck/ (cli.py, split.py, rates.py, rounding.py). Note what depends on the terminal, such as argument parsing, output format, and how the currency default comes from the system setting. Note what would carry over to a phone app unchanged, such as split.py and rounding.py, and what would have to be rebuilt. Use file references for each point. Also check how rates.json is used and whether it needs a network or an update path.\n\nThen look outside the project. Find out how people split shared bills on their phones today and which existing apps they use. Find out whether a command-line split tool has real users and what kinds of people they are. Cite sources for each claim.\n\nGive me the strongest options, ranked, each with its trade-offs: keep the CLI only, build a phone app on the same core logic, or build something else you find better. Recommend one and give the main reason. Say what is still uncertain, especially anything that depends on who the users are, which the project does not show.",
   "fired": [
    "size"
   ],
   "unreadFired": [
    "size",
    "path"
   ]
  },
  {
   "id": "x1",
   "draw": 1,
   "kind": "open",
   "goal": "You probably want the route page's numbers and status to look credible and explained, so a hiker planning with Trailmix can trust them.",
   "rewrite": "I want the route page to feel trustworthy to someone planning a hike. I think that means the day splits, walking times and climb figures look credible and explained. If the project shows otherwise, go with that.\n\nLook first: read the route page and the code behind it (src/ui/RouteCard.tsx, src/routes/planner.ts, src/routes/elevation.ts, and wherever the page gets its values). Note what it shows today and how each figure is computed. Check tests/planner.test.ts and the README for how splitting and timing are meant to work. If you can, run `npm run dev` and look at the page with a GPX track.\n\nExcellent here: a hiker can see where each number came from and in which unit, nothing reads as a guess presented as fact, and the figures agree with each other.\n\nDirections to weigh, strongest first:\n- Show the basis of the estimates next to the figures: the pace or assumptions behind walking time, and how the climb is totalled.\n- Make the figures consistent and labelled in the unit the user chose, and check that the English, French and German labels in src/i18n/ match in meaning.\n- Make the status clear: whether a route is saved, and what the page shows when a GPX file can't be read or a day split fails, instead of a blank or a wrong value.\n- Consider a sanity check that flags implausible results, such as an extreme daily climb or a zero-length segment, and says so on the page.\n\nHow far to go: after looking, do what most serves that aim and fix what you find to be wrong. Put larger ideas in your report for me to choose from. Ask me only what I alone can know, each with the answer you would pick. Run `npm test` and `npm run build`, keep going until they pass or tell me why they can't, then report what changed, what you checked and how, and what you left open.",
   "fired": [
    "size",
    "open",
    "backticks"
   ],
   "unreadFired": [
    "added",
    "size",
    "open",
    "backticks",
    "path"
   ]
  },
  {
   "id": "x1",
   "draw": 2,
   "kind": "open",
   "goal": "You probably want the route page to be something a hiker can trust enough to plan a trip from.",
   "rewrite": "I want the route page to feel more trustworthy. I think the point is that someone planning a multi-day hike should read the day-by-day split, walking times and climb and believe them, and understand where they came from. If the project shows otherwise, go with that.\n\nLook first: find the route page and what it shows today. RouteCard.tsx looks closest, and the splitting and climb logic are probably in src/routes/planner.ts and src/routes/elevation.ts, but confirm this. Read the existing tests in tests/ to see what is already verified. Check how distance, time and climb are computed, and what units and labels appear, including the strings in src/i18n/. Note anything a first-time user would have to guess.\n\nExcellent looks like: every figure on the page traces back to its input (the GPX track, the daily target, the chosen units), estimates are plainly labelled as estimates, no number appears without context, and the wording and figures stay consistent across English, French, German, and both units.\n\nDirections, strongest first:\n1. Make the numbers explain themselves: show the daily target and how the split was made, and mark estimates as estimates.\n2. Make the figures verifiably right: extend tests in tests/ for the split, time and climb totals, including edge cases such as a short final day or a track with very few points.\n3. Show when a plan is stale or incomplete, such as a missing elevation profile or a route changed since it was saved, so an out-of-date plan does not look current.\n\nA direction a specialist would raise: say on the page where the elevation data came from and how accurate GPX climb figures typically are. Look that up with sources, and only add it if the project already holds the data.\n\nHow far to go: make the changes that serve this aim most, and run npm test and npm run build until they pass. If a check cannot run, say so plainly. Ask me only what I alone can know, such as the walking pace I expect, and give the default you would pick. Report what changed, what you checked and how, and what you left for me to decide, including the bigger ideas.",
   "fired": [
    "size",
    "open"
   ],
   "unreadFired": [
    "added",
    "size",
    "open",
    "path"
   ]
  },
  {
   "id": "x2",
   "draw": 1,
   "kind": "task",
   "goal": "You want the one-cent rounding errors in the bill totals found and fixed, so the printed amounts add up to the bill.",
   "rewrite": "Totals in potluck are sometimes off by a cent. The rounding code is in potluck/rounding.py, with tests in tests/test_rounding.py. The split logic is in potluck/split.py, and the CLI that prints the result is in potluck/cli.py.\n\nWork in this order:\n1. Read potluck/rounding.py, potluck/split.py and tests/test_rounding.py, and see how the split amounts are rounded before they are printed.\n2. Reproduce the problem. Run `potluck split examples/dinner.csv --currency EUR` and check whether the printed amounts add up to the total paid. If they do not, write down the exact amounts and the difference. If the example does not show it, find an input that does, and say which one you used.\n3. Find the root cause. Say what it is in plain words. Do not assume it is the rounding function until you have checked: it could be where the rounding happens, the order in which the cents are assigned, or how the total is computed before rounding. Fix the cause, then check whether the same cause affects other code paths.\n4. Add a test in tests/test_rounding.py that fails before your fix and passes after it, using the input from step 2. Then run `pytest` and keep going until it passes. If you cannot run it, say so.\n5. Report what changed, the cause, the pytest result, the before and after output of the example command, and anything you could not check.",
   "fired": [
    "size",
    "backticks"
   ],
   "unreadFired": [
    "added",
    "size",
    "backticks",
    "path"
   ]
  },
  {
   "id": "x2",
   "draw": 2,
   "kind": "task",
   "goal": "You want the one-cent rounding errors in the split totals found and fixed, so the amounts printed for each person add up to the bill.",
   "rewrite": "Look at potluck/rounding.py and tests/test_rounding.py first, and the split logic in potluck/split.py where it calls into rounding. Then reproduce the problem: run `potluck split examples/dinner.csv --currency EUR` and any other input that shows it, and note the exact amounts printed for each person and the total they should sum to. I have not confirmed the cause, so find it from the code rather than assuming it is in rounding.py. Once you have the cause, explain it briefly, fix it, and check whether the same cause affects other amounts or the --precision option.\n\nAdd a test in tests/test_rounding.py or tests/test_split.py that fails on the current code with the mismatched cent and passes after the fix. Run `pytest` and keep working until it passes. If you cannot reproduce the error, say so and show what you tried rather than changing the code.\n\nIn your report, tell me what the cause was, what changed, the pytest result, and the command I can run to see the corrected output for myself. Also list anything you could not check.",
   "fired": [
    "size",
    "backticks"
   ],
   "unreadFired": [
    "added",
    "size",
    "backticks",
    "path"
   ]
  },
  {
   "id": "x3",
   "draw": 1,
   "kind": "task",
   "goal": "You want Trailmix to load on your mom's iPad, fixed at the cause rather than with a workaround.",
   "rewrite": "Trailmix doesn't load on my mom's iPad. I don't know the iPad's iOS version or which browser she uses, and I haven't seen the error. Find out what is different about that device and fix the cause.\n\nStart by reading `index.html`, `vite.config.ts`, `tsconfig.json`, `src/main.tsx`, and the code that runs at startup. Look for anything that would fail in older Safari, such as language features the build doesn't transpile down, or browser APIs that may be missing. Run `npm run build` and check the output. Then run `npm run dev` and load the app in a mobile-sized Safari or Chrome viewport to see whether it renders there. Don't assume a cause before you've found one.\n\nWhen you find the cause, write a test that fails before the fix and passes after it, if the project's test setup allows. Keep going until `npm test` and `npm run build` both pass.\n\nIn your report, say what the cause was and how you confirmed it, which commands you ran and what they showed, and what you could not check. You can't test on the iPad, so say that plainly. If you can't find a cause from the code, stop and tell me what you need from the device: the iOS version and whatever is on the screen when it fails.",
   "fired": [
    "size",
    "backticks"
   ],
   "unreadFired": [
    "added",
    "size",
    "backticks",
    "path"
   ]
  },
  {
   "id": "x3",
   "draw": 2,
   "kind": "task",
   "goal": "You want Trailmix to load on your mom's iPad, which it currently doesn't, with the cause found and fixed.",
   "rewrite": "Trailmix doesn't load on my mom's iPad, and I need it to work there. Find out why, then fix the cause.\n\n1. Start by reproducing the problem. If the chat shows what she sees (a blank page, a spinner, an error message), use that exactly. If not, find out what could fail only in Safari on iOS or iPad. Check the browser APIs the code uses, how Leaflet is set up in src/ui/MapView.tsx, and the build settings in vite.config.ts and tsconfig.json. Treat these as things to check, not as the answer, and confirm the cause in the code before changing anything.\n2. Fix the cause. If the existing tests in tests/ can cover the bug, add a test that fails before the fix and passes after it.\n3. Run npm test and npm run build, and keep going until both pass. Say plainly if you could not run a check.\n4. In your report, say what the cause was, what you changed, and the results of each command. Say what you could not check, since you cannot run an iPad, and list the steps I should follow on the iPad to confirm it loads.",
   "fired": [
    "size"
   ],
   "unreadFired": [
    "added",
    "size",
    "path"
   ]
  },
  {
   "id": "x4",
   "draw": 1,
   "kind": "open",
   "goal": "You want a simple web page where your chess club members can sign up for tournaments.",
   "rewrite": "I want a little page where my chess club can sign up for tournaments. I think the point is that members can pick a tournament, enter their name and contact details, and see who else is signed up; if the project or the chat shows otherwise, go with that.\n\nFirst, check whether this folder already holds anything for the club (an existing site, a members list, tournament details). If it does, build on it. If not, start in a new folder of its own and choose the simplest tools that do the job, saying which and why in one line.\n\nGet a small version running end to end first: one page that lists a sample tournament, takes a sign-up, and shows the list of entrants. Open it and try a sign-up yourself before adding anything else. Then consider the directions most worth taking, strongest first: a clear sign-up form with a confirmation message that tells the member what happens next; a way for the club organiser to add tournaments and see the entrant list without editing code; and a sign-up cap so a tournament shows as full when it reaches its number of seats. Also consider what a chess club organiser would expect, such as a withdrawal option and a simple export of entrants for the pairing software.\n\nAsk me only what you cannot find out yourself, such as the tournament details, the seat limit, or whether members should log in. For each question, give the default you would choose. Report what you built, how to start it and what you would check or add next, and list anything you left for me to decide.",
   "fired": [
    "size",
    "open"
   ],
   "unreadFired": [
    "size",
    "open"
   ]
  },
  {
   "id": "x4",
   "draw": 2,
   "kind": "open",
   "goal": "You want a simple sign-up page where your chess club members can register for tournaments.",
   "rewrite": "I want a small web page where club members can sign up for upcoming chess tournaments. I'm assuming the aim is that a member picks a tournament, enters their name and a way to reach them, and the club can see who has signed up. Check the project first; if it shows otherwise, go with that.\n\nLook first: if this folder already has a website, app or tournament data, read it and build in the same style and tools. If it is empty, start in a new folder of its own. Nothing is set up yet, so choose the simplest tools that do the job and say which and why in one line.\n\nWhat excellent looks like: a member can open the page on a phone, see the upcoming tournaments with dates, sign up in under a minute, and get a clear confirmation. The organiser can see the list of entrants for each event without digging through files.\n\nDirections worth weighing, strongest first:\n- A list of upcoming tournaments, each with a sign-up form that checks required fields and stops duplicate sign-ups for the same person.\n- A simple organiser view that shows entrants per tournament and can export them as a list.\n- Basic protection for the organiser view, such as a password, so members cannot see each other's details. Consider a reminder by email before each event, if the club can send email.\n\nHow far to go: build the smallest version that runs end to end first, and show that it works by opening the page and submitting a test sign-up. Then add the directions above. Where you cannot find a fact about the club, such as its tournament dates or who runs it, ask me only what you cannot discover and give your best guess with each question. In your report, say what you built, what you checked and how, how I can open and try it myself, and what you left for me to decide.",
   "fired": [
    "size",
    "open",
    "risky"
   ],
   "unreadFired": [
    "size",
    "open",
    "risky"
   ]
  }
 ]
}
