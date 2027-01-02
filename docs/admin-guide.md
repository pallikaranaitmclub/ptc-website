# Admin guide for ExCom

A short guide to the club website's admin pages. Screenshots will be added later.
## Sign in
1. Open the website address followed by `/admin` on your phone or laptop.
2. Enter your email and password. Wait a moment for the spam check under the form, then tap **Sign in**. If your login has two-step sign-in, enter the 6 digit code from your authenticator app next (see "Two-step sign-in" below).
3. Forgot your password, or want a new one? Tap **Forgot your password?**, enter your email, and open the link we send you on the same device within 15 minutes.
4. On a phone, tap **Admin menu** for the admin pages. Tap **Sign out** there when you finish, especially on a shared computer.

## Add a meeting and publish it
1. On the Dashboard, tap **Add a meeting**. The meeting number is already filled in.
2. Choose the date. Start and end times are in India time (4:00 PM to 6:00 PM is filled in).
3. Add the theme if it is announced. Add agenda rows: time, segment and who leads it.
4. For the 100th Milestone Meeting, choose **100th Milestone Meeting** as the kind of meeting.
5. Tap **Publish**: it shows on the website at once (**Save as draft** keeps it hidden). To change it later: **Meetings**, tap it, **Save changes**.
6. Chief guests and leaders: choose each person, their role and **Their message** (up to 1000 characters). Not in People yet? Use **Add a new leader** at the bottom. Name, message and photo show only while **Show this person on the website** is on for them in People.
7. Awards: on the meeting's page, under **Awards at this meeting**, choose the award, the winner and tap **Add this award**. Winners saved after a vote on the website go on the Wall of Fame by themselves; add only the others.
8. Photos: on the meeting's page, under **Photos**, tap **Poster**, **Group photo**, **Winners** or **Moments**, then describe each photo, tick consent and turn on **Publish**. One poster per meeting: unpublish the old poster before publishing a new one.

## Approve guestbook wishes
1. Open **Guestbook**. Wishes waiting for approval are listed first.
2. Tap **Approve** for kind wishes about the club. Tap **Reject** for anything else.
3. Tapped the wrong one? Tap **Undo** in the message at the top.
4. Approved wishes show on the guestbook page within a minute.

## Guests, RSVPs and messages
1. **Guests and RSVPs** (each one also emails the club inbox): tap **Call** or **WhatsApp**, then **Mark as followed up**. **Messages** works the same way.
2. Each guest shows **Invited by** (the member whose invite link they used) and a **Stage**: Registered, Came, Came again or Joined. After the meeting, tap **Came** (the date starts at the visit date; change it if they came another Sunday), later **Came again** or **Joined**. **Back to Registered** undoes it. Every change is recorded in the audit log.
3. The buttons at the top show only the guests at one stage. The **Dashboard** shows how many guests have their visit date this month, by stage.
4. The four WhatsApp buttons on each guest (**Welcome**, **Reminder**, **Thank you**, **Come again**) open WhatsApp on your phone with the text filled in. Nothing is sent until you press send in WhatsApp.
5. **Club QR code for posters** opens a page with the club's QR code (the Visit page, with no member's name) and **Print this page**.

## Role report
**Role report** shows how many roles each member took in the last 3 and 6 months, most first, and who took none in the last 3 months. Every booked role up to today counts, Table Topics talks too.
1. Look at **What is counted** first: it says for how many meetings the website knows the roles. A meeting without roles on the website is not in the counts.
2. **T360 names not linked to a member** lists booked roles the website could not match to anyone. They are not in any member's count.

Only admins see this page.

## Birthdays and anniversaries
1. Members add their own on **My profile**, under **Birthday and anniversary** (day and month only). You can add or correct them: **People**, open the person, **Save dates**.
2. **Birthdays** shows the next 30 days with a **Wish on WhatsApp** link, who has given no date yet, and a ready message to ask them in the club group.
3. **Morning alert**: one email around 7 AM India time, only on a day someone has a birthday or anniversary. Type the address and tap **Save alert email**; leave it blank to turn it off. **Send a test alert** shows what it looks like.

Only admins and the member see these dates. They are never on the website.

## Invite a guest (members)
Every member sees **Invite a guest** in **My profile**: their own link for the next published meeting, its QR code to show on their phone, and **Copy for WhatsApp** with a ready message. A guest who registers through it shows "Invited by" that member here. A link with a wrong code still works; it just does not say who invited.

## Guest emails
The website can email guests who gave an email. The welcome goes as soon as they register; the others go once a day at 6:30 PM India time (the same run as the weekly emails):
- **Welcome**: at once, when they register. If it could not go, the 6:30 PM run sends it, before their visit.
- **Reminder**: the day before their visit, with the map link. Not sent when they registered that same day (the welcome is enough).
- **Thank you**, with a **Join the club** link: the day after you mark them **Came**, only if they ticked "Email me about future meetings".
- **Come again this Sunday**: Thursday to Saturday after the Sunday they came, inviting them to the very next Sunday meeting (with its date). Only if they ticked the box and are still at **Came** (not Came again or Joined). If the thank-you goes the same evening, the nudge waits until the next evening.

Nobody gets the same email twice. Every email has a stop link; it stops all guest emails to that email address, also for later registrations.

1. Nothing is sent until you turn it on: **Settings**, tick **Send guest emails**, **Save guest emails**. It is separate from **Send weekly emails**. Untick it to stop all guest emails at once.
2. On each guest, **Guest emails** says which were sent, or "Stopped by the guest".
3. Mark guests **Came** within a few days of the meeting, or the thank-you is not sent (it waits at most 6 days). Mark them by Wednesday for the come-again nudge to go on Thursday.

## Visitors
1. The **Dashboard** shows how many people visited the website in the last 7 days. Tap it, or open **Visitors**.
2. Pick **Last 7 days**, **Last 30 days**, **Last 90 days** or **Last 12 months**. You see page views, unique visitors, how many registered, wrote or RSVP'd, and what share of visitors that is, then a chart per day (tap **Show the daily numbers** for the figures) and the top pages, sources, campaigns, devices and countries.
3. A visitor is counted once per day. Someone who visits on two days counts twice. Admin pages and browsers that ask not to be tracked are never counted.
4. To see which posters or WhatsApp posts bring visitors, add `?utm_source=whatsapp&utm_campaign=<a short name>` to the link you share. The name shows under **Campaigns**. Without it, a link opened from WhatsApp usually shows as **Direct**.
   - WhatsApp mostly sends no referrer, so the website cannot tell a WhatsApp visit from a typed address. Always share links with `?utm_source=whatsapp` to see WhatsApp visits under **Sources**.
   - A link with `utm_medium` or `utm_campaign` but no `utm_source`, opened where no referrer is sent, counts as **Other**. Always include `utm_source`.
5. Visit counts are kept for 13 months.

## Club pages (each save shows on the website at once)
- **Awards**: every award for the Wall of Fame, with a filter; add contest and Pathways awards here.
- **Journey**: milestones for Our journey (date, title, a short story, optional meeting number).
- **FAQs**: questions for New to Toastmasters; **Move up** and **Move down** set the order.
- **Resources**: links on the members' **Club resources** page (My profile, **Club resources**): videos, evaluation forms, guides. Only signed-in members see them. Paste a link, never upload a copy; for Toastmasters material link to toastmasters.org. Each July, change the contest rulebook link to the new season.
- **Table Topics questions** (My profile, **Table Topics questions**): the questions asked at past meetings, for signed-in members only. Any member can save one and remove their own; an admin with a member profile can remove any.
- **Testimonials**: a member's own words. Turn on **They said yes to this quote** only after they agree.
- **ExCom**: officers for each term. Write a full year like 2026-27, or a half-year term as the year and the month it starts: 2027-01 shows as "January to July 2027", 2026-07 as "July to December 2026". A saved officer shows at once, and the newest term shows first. One person can hold two roles: add them once for each role. Phone, email and photo follow the People switches. **Note from this officer** (optional): 3 or 4 lines on what the role taught them.
- **Gallery**: pick the meeting and the kind of photos, tap **Choose photos**. A photo stays private until you describe it, tick consent and turn on **Publish**.
- **Newsletters**: add an issue with its PDF (up to 10 MB) and an optional cover. The PDF stays private until **Published** is on.
- **Show on the website** off keeps an item as a draft. **Delete this ...** asks once more before deleting.

## People and consent
1. Open **People**, tap a person, or tap **Add a person**.
2. Every switch starts off. Turn one on only after the person has said yes:
   **Show this person on the website**, **Show their photo**, **Show their phone number**, **Show their email**.
3. Phone and email stay private unless their switch is on. Tap **Save changes**.
4. **Name in T360** (optional): write the person's name as T360 shows it. At the next T360 update (every 3 hours from 8 AM to 8 PM) their role bookings are linked to them. Capital letters and extra spaces do not matter. Only admins see it. Their name shows on a meeting's role board only while **Show this person on the website** is on; otherwise the role says "Booked".
5. **Photo** (on a saved person): tap **Add photo** (or **Replace photo**) and choose a JPG, PNG or WebP photo up to 10 MB. It is made smaller before upload. Tap **Save changes**. It shows on the website (ExCom, President's message, leader messages, testimonials) only while **Show this person on the website** and **Show their photo** are both on; otherwise only admins can see it. To delete the photo, tick **Remove photo** and tap **Save changes**.

## Meeting flyer
1. Open **Meetings** and tap **Flyer** beside an upcoming meeting. The flyer has the theme, date, time, place, chief guest, main roles, speakers, contact and a QR code that opens the guest form for that meeting.
2. On your phone tap **Share on WhatsApp**, pick WhatsApp and then the group. On a computer it downloads the picture and opens WhatsApp with the caption; attach the picture there.
3. A box at the top says what is still missing, such as the theme. Fill it in on the meeting and the flyer changes by itself.
4. A name shows only while **Show this person on the website** is on for that person. Guests in a role are left out.
5. **Thursday email**: every Thursday around 10 AM India time the next meeting's flyer and caption go to the address saved there. Leave it blank to turn it off.

## Winners flyer
1. After the meeting, save the winners on the voting page (or add them under **Awards at this meeting**).
2. Open **Meetings** and tap **Winners flyer** beside the past meeting, or open the meeting and tap **Winners flyer for this meeting**. It is ready once the meeting is over.
3. Share or download it like the meeting flyer.
4. A winner shows only while **Show this person on the website** is on for them. Guests are left out. A box at the top says which award has someone left out.

## Roles from T360
Members book roles in T360. The website copies them five times a day (8 AM, 11 AM, 2 PM, 5 PM, 8 PM).
1. **Meetings** shows "Open roles: X of Y" for each upcoming meeting that has a T360 meeting on the same date, and the time of the last T360 update.
2. "T360 has a meeting on ... with no site meeting": add a meeting on that date here so its roles can show on the website. "..., but the site meeting that day is a draft": publish that meeting to show its roles.
3. Tap a meeting: **Roles from T360** lists every role with the name as T360 has it. "not linked" means no person in People has that Name in T360 yet.
4. A red warning "The T360 update is late" means the copy stopped. The website keeps showing the last copy. Tell the person who looks after the website.
5. "N calls with a wrong secret in the last hour" alone is no cause for alarm: anyone with the website's public key can make such calls, and they change nothing. It matters only together with the red warning.

## Roles booked on the website
Members keep using T360 through December 2026. You can switch one meeting at a time to booking on the website; every other meeting stays on T360.
1. Open **Meetings** and tap the meeting. Under **Roles booked on the website**, tap **Set up roles from the template**. It adds the 38 usual roles (Toastmaster of the Day, speakers, evaluators, Table Topics Speakers and so on). Tapping it again only adds roles that are missing.
2. Fix the list: **Add a role** (for example "Evaluator 6"), or open **Change** on a role to rename it or remove it. Two roles in one meeting cannot have the same name. Only an open role can be removed; clear it first.
3. Tap **Book on website**. From now on the meeting's page shows the roles with a **Book** button for signed-in members, and T360's copy of that meeting is no longer shown. The T360 update never changes these roles.
4. Members book one role per meeting (they may also take one Table Topics Speaker slot). They can withdraw until 24 hours before the start; after that the page says "Ask the VPE". Nobody books or withdraws on the website after the start.
5. You can always change a role, even late or after the start: open **Change**, pick a person under **Who has this role** and tap **Assign**, or pick "A guest", type the guest's name and tap **Assign**. The website shows a guest as "Guest", never the name. **Clear** makes the role open again. You may give a member a second role here; the one-role rule is only for members booking themselves.
6. A member's name shows on the page only while **Show this person on the website** is on; otherwise the role says "Booked".
7. To tell the club, use **Share open roles on WhatsApp** on the meeting's page. Emails go out only when **Send weekly emails** is on (see "Weekly emails" below).
8. **Switch back to T360** works only when no role of the meeting is booked. If any is, clear them first (tell those members), then switch back.

## Meeting agenda
A meeting booked on the website gets an agenda page at `/meetings/<number>/agenda`, linked from its roles with **See the agenda**. It follows the bookings by itself: when someone books, withdraws or is assigned, the agenda changes. There is no publish step. Clock times start at the meeting's start time, in India time. A role nobody has booked shows "Open". The page shows a member's name only while **Show this person on the website** is on; otherwise it says "Member". A guest always shows as "Guest". Anyone can print the page with **Print the agenda**. The page comes down once the meeting has ended (its end time, or its start time when it has none); it can take up to a minute. Nothing is emailed or posted for you.
1. Open **Meetings** and tap the meeting. Under **Agenda**, change the minutes of any segment, move it with **Up** and **Down**, untick **Show** to hide it, or **Add a segment** with a title, an optional person or note, and minutes. Tap **Save agenda**. The times below each segment change as you edit.
2. The Educational or Keynote segment shows only when someone has that role.
3. Speeches are paired with evaluators in order: the first booked speaker (Prepared Speakers, then Ice Breakers) with Evaluator 1, and so on. To change a pair, choose another evaluator under **Speakers and evaluators** and tap **Save agenda**.
4. **Reset to template** goes back to the usual 17 segments and the order pairing.
5. **Copy for WhatsApp** copies the agenda with full names, for the club group. **Copy for LinkedIn** copies it with only the names of people who said yes to the website, and "Member" for the rest. If copying does not work on your phone, open **Show the text** and copy it by hand.
6. Every change is kept in the change log.

## Running the vote on meeting day
Each meeting has its own QR code. It opens a page on people's phones with four tabs: **Check in**, **Vote**, **Feedback slips** and **Rate the meeting**. Guests and members both use it; members who are signed in vote as themselves.
1. Who runs it: the member booked as **Toastmaster of the Day** for that meeting, or any admin. The TMOD finds it in **My profile** ("You are TMOD of #106: run voting"). Admins open the meeting in **Meetings** and tap **Run voting and feedback for this meeting**.
2. Before the meeting: tap **Fill from roles**. It lists the booked speakers, evaluators, Table Topics speakers and role players under the five awards; the Timer, Ah-Counter and Grammarian go under **Best TAG Role Player**. Add a name that is missing (a guest who took a role), rename or remove one. Names can change only until you open voting.
3. Show the QR code on your phone or the screen, or tap **Copy for WhatsApp** and post the link in the meeting group.
4. Near the end, tap **Open voting**. Voting can open only on the meeting day. People tap one name in each award and can change it until you close. The results show live on your screen; nobody can see who voted for whom.
5. Tap **Close voting**. Once closed, voting cannot open again. If you forget, it closes by itself 4 hours after the meeting starts (the screen then says "Voting closed by itself 4 hours after the start."); changing the start time afterwards does not open it again. If it says "Tie at the top", decide the winner. Choose the winner of each award and tap **Save winner** (the leading name is chosen for you). The TMOD can save winners up to 7 days after the meeting; after that, ask an admin.
6. The link works on the meeting day and for 7 days after (for slips and ratings). After that it says "This link is not active."

## Meeting day: check-in, Timer and Ah-Counter
The meeting's QR code opens on **Check in** first (until voting opens).
1. **Members** who are signed in tap **I'm here** once. The page then says "Checked in at 10:02 AM". Check-in works only on the meeting day.
2. **Guests** fill a short form: name and mobile number, email and how they heard about us if they like, the same consent box as the visit form, and "Email me about future meetings" (not ticked unless they tick it). A guest who registered for that day moves to **Came** in **Guests and RSVPs**; a guest who came before moves to **Came again**; anyone else is added at **Came**. A guest who has joined stays **Joined**.
3. **Attendance**: the TMOD's screen (**Run voting** in **My profile**) shows how many members and guests are in, who is in, who is not yet in, and guests by first name. The TMOD can tap **Mark present** next to a member on the meeting day. In **Meetings**, an admin sees the same list with guests' full names, can mark present on any day, and can tap **Take off** to remove someone marked by mistake. Every change is kept in the change log.
4. **Timer**: the member booked as Timer finds **You are Timer of #106** in **My profile** (the TMOD and admins have a **Timer's screen** link on the TMOD's screen). Each timed speaker has a row with the usual limits; tap **Change limits** to change them. Tap **Start**: the screen turns green, yellow and red at the limits; tap **Stop** and the time is saved. A time can also be typed as m:ss and saved. Add a row for a Table Topics speaker from the floor; only rows added by hand can be removed. The report at the bottom lists each time as Under, Within or Over (30 seconds' grace each side); tap **Copy for WhatsApp**.
5. **Ah-Counter**: the same way, **You are Ah-Counter of #106**. Each person with a role has a row; tap the big **+** button for a word each time you hear it, the small minus to take one off. Every tap is saved at once; if a tap does not reach the website the row says so. Tap **Copy for WhatsApp** for the report.
6. The Timer, the Ah-Counter and the TMOD can make changes from the meeting day to 7 days after; after that, ask an admin.
7. Each member sees their own times and filler counts in **My profile**, under **Your meeting stats**. Times and counts are deleted 24 months after the meeting; attendance is kept.

## Meeting day: Grammarian

1. The member booked as Grammarian finds **You are Grammarian of #106** in **My profile** (the TMOD and admins have a **Grammarian's screen** link on the TMOD's screen).
2. **Word of the day**: the word from the Grammarian's booking is filled in. Add the meaning and an example sentence and tap **Save word**.
3. Each person with a role has a card. Tap **+ Used the word** each time they use the word of the day (the small minus takes one off); each tap is saved at once. Write **Good use of language** and **To improve** notes and tap **Save notes**. Add a speaker from the floor with **Add speaker**; only speakers added by hand can be removed.
4. The report at the bottom has the word, who used it and the notes. Tap **Copy for WhatsApp**.
5. The Grammarian and the TMOD can make changes from the meeting day to 7 days after; after that, ask an admin. Each member sees the Grammarian's notes about them in **My profile**. Notes are deleted 24 months after the meeting; the word of the day is kept.

## Recaps and history
Nothing extra to type: the recap and the history are read from the roles, the saved winners, the check-ins and the awards.
1. **The meeting page** of a past meeting shows **At this meeting** once the meeting has ended: the winners, how many members and guests came, the word of the day and who did which role, with speech titles. A member's name shows only if their "Show my profile" switch is on; otherwise it says "Name not shown". Guests are always shown as "Guest". Times and filler counts never show on the website.
2. **Share the recap**: the TMOD's screen (**Run voting**) and the meeting's page in **Meetings** have two texts ready to copy. **WhatsApp** has full names, guests too, for the club's own group. **LinkedIn** has only the names members allowed on the website. Both fill in as winners are saved and people check in; copy them after the meeting.
3. **My history** in **My profile**: each member sees their own roles (newest first, with speech titles and Pathways details they typed), speeches by Pathways path, awards and wins, and how many meetings they checked in to. Only the member and admins see it.
4. **People**: an admin opens a person to see the same **Club history** at the bottom.
5. Meetings from #46 on have their roles from T360. Speech titles show for the ones printed on the T360 agenda; meetings booked on T360 after the import show roles and winners but no speech titles.
6. **Wall of Fame**: each winner saved with **Save winner** goes on the Wall of Fame once the meeting is over (it can take a minute). Only members whose "Show my profile" switch is on appear; guests never do. A winner you already added in **Awards** shows once. To correct one, open **Run voting and feedback for this meeting** and save another winner, or clear it. To keep a winner off, add the same award in **Awards** as a draft.

## Feedback
1. **Feedback slips** are short notes to a speaker of the meeting (Prepared Speaker, Ice Breaker, Educational or Keynote) who is a member with a login, taken from the booked roles (not from the voting names): what worked well and one thing to try next time. The writer may leave their name or stay anonymous. Each speaker reads their slips in **My profile**, under **Feedback on your speeches**.
2. **Rate the meeting**: 1 to 5 stars, what people enjoyed, what to improve, and for guests, whether they would come again. Sending it again changes the same rating.
3. **Feedback** in the admin menu shows the average stars per meeting (members and guests counted apart), then every rating and slip. Tap a meeting to see only its feedback. The website never records who wrote a slip or a rating; a name shows only when the writer typed one.
4. If a slip or rating is abusive, tap **Delete this slip** (or rating), then **Yes, delete**. It is gone for good, also from the speaker's profile. The deletion is kept in the change log.
5. For a guest who came, the thank-you email and the WhatsApp **Thank you** button in **Guests and RSVPs** add "Tell us how it went" with the rating link of the meeting they came to, while the link still works. When two published meetings share that day, the email leaves the link out.

## Weekly emails
Once a day at 6:30 PM India time the website can email members about each meeting booked on the website (not T360 meetings) that starts within 7 days. With a special meeting midweek, members may get two emails on one day, one for each meeting:
- 6 days before: **Roles open**, to every member with an email.
- 4 days before: **Still open**, to members with no role yet. Not sent when every main role is booked.
- 2 days before: **Add your speech details**, to role holders whose speech title, theme or word of the day is missing.
- 1 day before: **Final agenda** with full names, and each role holder's own line, for example "Your role: Timer, 4:20 PM to 4:25 PM".

If a day is missed, the next day catches up. An email that failed is tried again by the next runs while it still matters (Roles open and Still open until the details day; the details and the final agenda until the meeting starts). Nobody gets the same email twice. Alumni, guests of honour and guests never get these weekly emails (guests have their own, see "Guest emails").

1. Nothing is sent until you turn it on. First open the **Dashboard**: **This week** shows the next website meeting, each message's WhatsApp text (**Copy WhatsApp text**), an **Email preview**, and how many members it would go to.
2. **Send test to me** sends that message to your own admin email only, marked "[Test]". Check how it looks on your phone. You can send up to 5 tests in 10 minutes.
3. When you are happy, open **Settings**, tick **Send weekly emails** and tap **Save weekly emails**. Untick it to stop all weekly emails at once.
4. **This week** shows, for each message, how many were sent, failed (tried again later) and are being sent now, and the last run: when, what happened, how many were sent and failed, and short failure codes (for example `resend_422`). It never shows who. Tell the person who looks after the website if "The run failed" or "Not set up yet" stays for more than a day.
5. Every email has a stop link. A member can also turn **Meeting reminder emails** off and on in **My profile**. You cannot change this for a member; ask them.

## Change contact details
1. Open **Settings**. Change the meeting day and time, the venue, the contact person and phone, or the **President's message** (it shows only with the President's name and their consent switch on; the photo comes from People: the President of the newest ExCom term, spelt the same as the name here, when **Show this person on the website** and **Show their photo** are on).
2. Write phone numbers with the country code, for example +91 90000 00000.
3. Tap **Save settings**. Every page, including the WhatsApp buttons, uses the new details at once.

## Add another admin
1. The website owner invites the person by email in Supabase (Authentication, Users, Invite user). They set a password.
2. Open **Team**. Under **Add an admin by email**, enter the email they were invited with and tap **Add as admin**.
3. "That email has no confirmed account yet" means they have not opened the invite, or the email is different.
4. To remove an admin, tap **Remove**, then **Yes, remove**. The last admin can never be removed.

## Two-step sign-in
Two-step sign-in adds a second step to your admin sign-in: after your password you enter a 6 digit code from an authenticator app on your phone (for example Google Authenticator or Microsoft Authenticator).

### Set it up
1. Install an authenticator app on your phone.
2. Sign in to the admin pages. On the **Dashboard**, tap **Set up two-step sign-in** (or open the website address followed by `/admin/two-step`).
3. Tap **Set up two-step sign-in**. The page shows a key. On your phone, tap **Copy key**, then in your app choose "Enter a setup key" and paste it. If the page says "Could not copy", press and hold the key to copy it. The entry in your app is named "PTC website admin".
4. Enter the 6 digit code the app shows and tap **Turn on two-step sign-in**. You see "Two-step sign-in is on for your login" and you stay signed in.
5. Setting up from a computer? Scroll to the picture under the button, scan it with the app on your phone, then enter the code as in step 4.
6. If you start setting up again, the page says "This is a new key. Delete the earlier entry in your app." Delete the earlier entry, then add the new one.
7. **Team** now shows your login as set up, with the date and time.

### Sign in after that
1. Enter your email and password as before.
2. Enter the 6 digit code from the app and tap **Continue**. "That code is not right" means the code was mistyped or has changed: check the app and try again.
3. If the code is refused again and again, set your phone's date and time to automatic.
4. After 5 wrong codes, or when the code step says "Too many tries", wait 15 minutes and try again.
5. On each device you enter the code again after 30 days.
6. When you enter the code, other devices where your login is signed in without the code are signed out. Sign in there again when you need them.
7. Want a new password? **Forgot your password?** and the member page **Set or reset my password** both ask for the app code before the new password form.

### Confirm another admin
Sometimes an admin sees "Ask another admin to confirm your two-step sign-in" after setting up: when two-step sign-in is required for everyone, or when they set up again after losing their phone.
1. Check with them first, in person or by phone, that they set it up just now.
2. Open **Team**. Their row says "waiting for an admin to confirm". Check the date and time shown there with them.
3. Tap **Confirm two-step**, then **Yes, confirm**. They tap **Check again** on their page and the admin pages open for them.

You can never confirm your own login.

### Require it for all admins
1. Open **Settings**, then **Two-step sign-in**. The button works once at least 2 admins have two-step sign-in, and your own login is one of them. The card shows how many admins have it.
2. Tap **Turn on**, then **Yes, turn on**. This cannot be turned off from the website. Only the website owner can turn it off.
3. From then on an admin without two-step sign-in sees only the setup page, and another admin confirms them on **Team**. The last admin with two-step sign-in cannot be removed.

### Lost or new phone
1. Tell the website owner. The owner deletes your authenticator app in Supabase (Authentication, Users, your login, Factors), in the dashboard and never by SQL.
2. Sign in with your password and set up again as above.
3. Ask another admin to confirm you on **Team**. Until they do, your login cannot use the admin pages.
4. If no other admin has two-step sign-in, the owner clears your two-step record with the SQL in `docs/database.md` ("Two-step sign-in for admins") and you set up as new.

Do not remove your own authenticator app from your login in any other way. If you change phones, move the app to the new phone first.

### For the website owner
- Before applying the migration, check in Supabase that no admin already has a verified factor (Authentication, Users, the user, Factors). Such a login cannot use the admin pages from the moment the migration lands until the new website is live and they set up.
- After each admin sets up, check that **Team** shows a date they recognise and that their login has exactly one verified factor in Supabase. Keep phone, WebAuthn and recovery-code MFA off for the project.
- The optional Auth hook (README, "Supabase setup for the admin pages") holds an authenticator app for 15 minutes after 5 wrong codes. It needs a Supabase plan that offers the "MFA verification attempt" hook.
- The code step needs `FORMS_GATE_SECRET` on the deploy (the same value the public forms use). Without it no code is checked and the page says to try again.
- Turning the requirement off, and clearing one admin's two-step record, are owner SQL only: see `docs/database.md` ("Two-step sign-in for admins").
- Going back: the website works with or without the database change. To stop using two-step sign-in, turn the requirement off with that SQL, clear each admin's record the same way, and delete their factors in the Supabase dashboard. Run that SQL before putting an older website build live: an older build has no code step, so admins with two-step sign-in cannot open the admin pages until then.

## Never do this
- Never share your password or a code from your authenticator app, or sign in for someone else. Each admin has their own login.
- Never turn on a consent switch without asking the person first.
- Never approve a wish that has a phone number, an email, a link or an advert in it.
- Never post guests' phone numbers or messages anywhere outside the club's ExCom.
