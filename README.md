# Meeting Cost Calculator

A Chrome extension that shows what a meeting costs in real time, then tells you whether it was worth a meeting, could have been a Slack, or should have been an email.

**Version:** 1.1.0 · **Platform:** Chrome (Manifest V3)

## How it works

1. **Join a Google Meet call.**
   - **Recurring meeting** (a Meet link you've tracked before): it starts counting on its own with the same people as last time, and shows a small note with **Edit people** and **Don't track this one**.
   - **New meeting:** a small corner card (it never covers the call) offers **Start counting** with Meet's head count at your average salary, or **Add roles** for job titles and salaries. In quick mode the count follows Meet as people join and leave.
2. **Watch the counter.** A draggable counter shows the running cost, cost per minute, time and head count. Amber at $150, red at $500. Pause, edit people or end it from the counter. Changing people only affects the cost from that moment on.
3. **Leave the call and tap twice.** "Was a decision made?" and "Could it have been shared in writing?" give the verdict instantly:

| | Couldn't be written | Partly | Could be written |
|---|---|---|---|
| **Decision made** | ✅ Meeting | ✅ Meeting | 💬 Slack |
| **Partly** | ✅ Meeting | 💬 Slack | ✉️ Email |
| **No decision** | 💬 Slack | ✉️ Email | ✉️ Email |

4. **Optional detail** (meeting type, who contributed, next steps, real time discussion) fine tunes the score and adds tips, like "Only one or two people contributed. With 3 people it would have cost $177 instead of $221." Meeting type is guessed from the meeting name.
5. **Share it.** Download or copy a 1200 x 630 share card, or open a prefilled scorecard email.

For Zoom, Teams or in person meetings, click the extension and **Start a meeting timer on this tab**.

## Install

1. Keep this folder somewhere permanent.
2. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick this folder.
3. Join a Google Meet call to see the pop-up.

## The math

- Hourly cost = annual salary / 2,080 hours (or the hourly rate as typed), times the count for each role.
- Optional: include benefits and overhead (x1.3).
- Email alternative = 15 minutes of the organizer's time to write it + 3 minutes for everyone else to read it, at the average hourly cost.

| Level preset | Salary |
|---|---|
| Junior | $65,000 |
| Mid | $95,000 |
| Senior | $135,000 |
| Manager | $150,000 |
| Director | $190,000 |
| Custom | whatever you type |

**Value score:** each answer pair has a base score (decision yes: 90 / 75 / 50; partly: 70 / 45 / 25; no: 40 / 25 / 10 for written no / partly / yes). Optional detail adds or removes 5 points each but never moves the meeting out of its verdict band (60+ meeting, 35 to 59 Slack, under 35 email).

**Quick start** uses Meet's head count x the average salary set in the popup (default $110,000).

## Privacy

- Titles, salaries, remembered attendees per Meet link, saved lists and meeting history stay in `chrome.storage` on this computer.
- Nothing is recorded from the meeting itself: no audio, video, chat or names. Only the number on Meet's People button is read.
- Runs automatically only on meet.google.com; on other sites only when you start it.

## Files

| File | Role |
|---|---|
| `manifest.json` | Extension config |
| `roles.js` | Level presets, cost math, the two question verdict matrix, optional detail, tips |
| `content.js` | Meet detection, recurring meeting memory, quick start card, roles pop-up, live counter, end card, share card |
| `popup.html` / `popup.js` | Start a timer on any tab, last 7 days, recent meetings, average salary and other settings, CSV export |
| `icons/` | Extension icons |
