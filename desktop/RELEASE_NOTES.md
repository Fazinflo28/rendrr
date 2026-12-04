Rendrr for Mac. The app opens the Rendrr editor in its own window, so every Rendrr update shows up without a new download.

**Which file**
- **Rendrr-Mac-AppleSilicon.dmg** for Macs with an Apple chip (M1, M2, M3, M4). Apple menu > About This Mac says "Chip: Apple M…".
- **Rendrr-Mac-Intel.dmg** for older Macs. About This Mac says "Processor: … Intel".

**Install**
1. Open the .dmg and drag **Rendrr** onto **Applications**.
2. Open Rendrr from Applications. The first time, macOS says it cannot check the app (it is not from the App Store yet). Click **Done**.
3. Open **System Settings > Privacy & Security**, scroll down, click **Open Anyway** next to Rendrr, then **Open**. You only do this once.
   (Or in Terminal: `xattr -cr /Applications/Rendrr.app`, then open it.)
4. Click **Log in with your browser**. Your browser opens Rendrr (log in there if you are not already) and asks to allow the app: click **Allow**, then **Open Rendrr** if your browser asks. The app logs in by itself.

Updating from an older Rendrr app: drag the new one into Applications and choose Replace.

**Renders on your Mac**
While the app is open, previews and finals are made on this Mac with its own FFmpeg; graphics, the person's cut-out and
the checks still use Rendrr's cloud. Finals made here go straight to Downloads (and Rendrr keeps a copy to share).
The first time, macOS asks whether Rendrr may use your Downloads folder: click **Allow**.
This Mac makes up to 5 renders at once. To stop one, choose **File > Stop Export** (or right-click Rendrr in the Dock) and pick it, or stop them all. Every render running, on the cloud or a computer, is also listed at the bottom right of the app: each with its video, what it is (preview or final export), how far it is and **Stop**. Notifications say which video and what was made.
If you said no, finals go to **Movies > Rendrr** instead. A big final (4K with graphics) that
runs short of memory is made again with lighter settings before the cloud takes it over. If
this Mac cannot take a render, or you quit the app, Rendrr's cloud makes it. Closing the window keeps Rendrr running in
the Dock (it still renders here); quit it with Cmd+Q. Turn it off in Rendrr > Settings >
Where renders run. Footage this Mac fetches is kept in ~/Library/Caches/Rendrr (up to 20 GB), originals from your
Google Drive too, so the next export of the same footage downloads nothing. Big files download in several parts at
once, and heavy exports are made in pieces so a MacBook Air does not run out of memory. If an export still runs out of
memory, this Mac makes it again in pieces before Rendrr's cloud takes over. While the app is open and rendering here is on,
it keeps the Mac from going to sleep (the screen can still turn off), so renders keep coming to this Mac. Closing the
lid still puts it to sleep; turning rendering off in Settings lets it sleep again.

Finals you save go straight to your Downloads folder. Links to other sites open in your browser.

Rendrr for Mac includes FFmpeg (GPL, ffmpeg.org).

**New in this version**
- The new Rendrr look: the redesigned header, Explore, Download and Storyboard pages.
