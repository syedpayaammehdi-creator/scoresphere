-- Open a GarageBand project and export it with Share > Export Song to Disk
-- (default settings: AAC into ~/Music/GarageBand). Used by tools/sync-music.js.
-- usage: osascript gb-export.applescript /path/Song.band "Song"
on run argv
  set proj to item 1 of argv
  set wantName to item 2 of argv
  tell application "GarageBand" to activate
  do shell script "open -a GarageBand " & quoted form of proj
  tell application "System Events" to tell process "GarageBand"
    set ok to false
    -- GarageBand can take a few minutes to show a project (it loads every loop first)
    repeat 480 times
      delay 1
      repeat with c in (UI elements)
        try
          set sr to subrole of c as text
          if sr is "AXStandardWindow" and (name of c as text) starts with wantName then set ok to true
          -- closing the previous song: don't save it
          if sr is "AXDialog" then
            repeat with b in (buttons of c)
              if (name of b as text) is in {"Don’t Save", "Don't Save"} then perform action "AXPress" of b
            end repeat
          end if
        end try
      end repeat
      if ok then exit repeat
    end repeat
    if not ok then return "ERROR project window never appeared"
    delay 3
    set frontmost to true
    click menu item "Export Song to Disk…" of menu 1 of menu bar item "Share" of menu bar 1
    set d to missing value
    repeat 40 times
      delay 0.5
      repeat with c in (UI elements)
        try
          if (subrole of c as text) is "AXDialog" and (name of c as text) is "Export Song to Disk" then set d to contents of c
        end try
      end repeat
      if d is not missing value then exit repeat
    end repeat
    if d is missing value then return "ERROR no export dialog"
    set g to UI element 1 of d
    perform action "AXPress" of (first UI element of g whose role is "AXButton" and name is "Export")
  end tell
  return "OK"
end run
