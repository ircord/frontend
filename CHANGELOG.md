# Changelog

What changed for people using IRCord, newest release first. Each release lists what is **New**,
**Improved** and **Fixed**, in plain words. Changes nobody using the app would notice are left out.

## Unreleased

## v0.19.0 — 2026-12-14

### New

- Join a server-wide voice channel and keep talking as you browse other conversations.
- Choose and test your microphone in Settings → Voice & video.
- Reduce background noise in voice calls with Enhanced noise suppression.
- Adjust microphone gain and echo cancellation, and set each caller’s volume on your device.
- Create, rename, or delete voice channels and set their audio bitrate as a server owner.
- Deafen during a voice call to mute your microphone and silence incoming audio.

### Improved

- Find voice rooms beside text channels and manage your call from the bottom-left connection panel.
- Choose 128, 160, or 192 kbps for a voice channel.

## v0.18.2 — 2026-12-12

### Improved

- You can open the links posted in one channel from that channel's header or its menu. On phones, the menu has this option and the header keeps its room for the channel name.

## v0.18.1 — 2026-12-08

### Fixed

- Pressing Enter after typing a full @name now completes that name, even when a longer name or a display name that starts the same way is listed first. In a direct conversation, typing the other person's @name and pressing Enter completes it instead of sending the name alone. The next Enter sends, and holding Enter down no longer sends the completed name at once.

## v0.18.0 — 2026-12-07

### New

- Channel operators can tag a channel as News or Gallery and choose whether it appears in server-wide views. Links then lists your server-wide channels, with a channel tag filter and an Include NSFW switch that it remembers. Secret, private, invite-only and password-protected channels stay out unless their operators include them or you choose them. NSFW channels stay out until you turn on Include NSFW. Search accepts `channel-tag:`, and the channel guide shows each channel's tags.
- News lists the stories posted in channels tagged News as a feed, with each story's headline, site, summary, picture, time and channel. Open it from the sidebar for all your server-wide news channels, or from a news channel's header for that channel. In the sidebar's feed, NSFW channels stay out until you turn on Include NSFW.
- Gallery shows the images and GIFs from your channels tagged Gallery as a wall of pictures. Open it from the sidebar, or from a channel's header to see only that channel's images. Gallery has its own Include NSFW switch, and pictures from NSFW channels stay covered until you select them or show NSFW content.
- Administration has a Channel tags section, where server owners add their own channel tags beside News and Gallery, and rename or remove them. Channel operators choose these tags for their channels, and Links, search and the channel guide show them by name.

## v0.17.0 — 2026-12-02

### New

- Settings has a Bots section. Add a bot with its password, then change its profile, picture and password from your own account, or hand it over to someone else.
- A bot's profile card shows who manages it. Select the name to open that person's profile.
- Administration has a Bots section, where server owners assign, change and remove a bot's owner.
- A desktop app that supports it can ask you to confirm with a passkey in your browser. This covers changing a bot's password, handing a bot over and deleting a bot.

## v0.16.1 — 2026-12-01

### Fixed

- Opening a busy channel full of joins and leaves now stays on the newest messages. The button at the bottom no longer keeps switching between Jump to present and Viewing older messages.
- Pressing Enter on a name you typed in full after @, such as @ada, now completes it like any other suggestion, so you can keep writing. Before, Enter sent the message with only the name in it. The same applies to a channel typed in full after #.

## v0.16.0 — 2026-11-30

### New

- A desktop app that supports it can ask you to confirm with a passkey in your browser, in place of your current password, when you change your password or delete your account there.

### Improved

- A link can now open Settings straight at Add a passkey, so the desktop apps can send you there.
- Experimental: when a passkey cannot add devices to encrypted chats, the message now says that a passkey added before this feature may need adding again, and offers to add a new one.

## v0.15.1 — 2026-11-30

### New

- Experimental: in the IRCord desktop app, Settings → Encryption can now let a passkey add devices to your encrypted chats. Your browser opens for the passkey prompt. You no longer need a browser that is already in your encrypted chats.

## v0.15.0 — 2026-11-30

### New

- Experimental: a desktop app that supports it can let a passkey add devices to your encrypted chats. You confirm with that passkey on a page in your browser. You no longer need to add the browser to your encrypted chats with a code first.

## v0.14.0 — 2026-11-29

### New

- Experimental: add a new browser or desktop app to your encrypted chats with a passkey, instead of typing a code on another device. Turn it on for a passkey in Settings → Encryption first; it is off until you do. Your encrypted chats open on the new device when your other devices, or the people you chat with, next come online. Your other devices tell you when a device was added, and every device you approve with a code can now approve others too.

### Fixed

- Security: encrypted chats and groups now include only devices that your own verified device list shows. A server can no longer add its own device to a new group, or bring back a device you signed out of.
- Encrypted chats now add only the devices on a person's verified device list, identified by each device's own keys. A server can no longer add a signed-out device or another person's device by mislabeling its keys. It also cannot do so by sending an older device list, or by holding back a list your device already verified. When a list cannot be verified, the chat says that the person's new devices are on hold. Creating a group or adding people now leaves out anyone whose devices cannot be verified, and says who. People whose devices never published a device list can join encrypted chats once they open an up-to-date IRCord.

## v0.13.1 — 2026-11-29

### Fixed

- Signing the desktop app in through the browser now asks for your password or a passkey when you signed in to the browser more than five minutes earlier. Before, nothing happened after you pressed the button.

## v0.13.0 — 2026-11-29

### New

- Sign in with a passkey instead of your password. Add one in Settings → Account → Passkeys. Then pick it on the sign-in screen, or from your browser's suggestions in the username field. You can name, rename and remove passkeys. A passkey can also stand in for your current password when you change your password or delete your account.

### Fixed

- Experimental: an encrypted group you create or join now appears under Channels, with the server's other channels. Groups also show in the collapsed conversation list, by their name, and get a number key like other channels.

## v0.12.1 — 2026-11-28

### Fixed

- Experimental: New encrypted group now suggests people as you type, with their names and pictures: people you have direct messages with first, then people from your channels, then everyone else on the network. Chosen people appear as removable chips, and you can still add an account name nobody matches. People who cannot join, such as bots, say why. People who have not set up encryption yet get a short message from you and join the group on their own once they set it up; until then the group's details list them as waiting, and you can cancel their invitation.

## v0.12.0 — 2026-11-28

### New

- Experimental: create encrypted groups with a title and the people you choose, from the lock next to Direct messages. People can be on any IRCord server of the same network, and each gets an invitation to join or decline. The creator and the admins they appoint add and remove people, everyone can leave, and the group’s details show each person’s devices and how many of them you verified. Every message in an encrypted group notifies you, unless you mute the group.
- Experimental: encrypted direct messages now also work with people on other IRCord servers of the same network. When encryption for your account is set up on another IRCord server, the app says so and points you there.

### Fixed

- Experimental: your other devices now read and send in encrypted groups you create and in encrypted chats you start with people on other IRCord servers. Before, only the device that started them could read them. A device you approve later joins them too.

## v0.11.1 — 2026-11-28

### New

- Experimental: a person’s menu now has Start encrypted chat, which opens your direct messages with them and the panel that starts encryption. When encryption cannot start, the item is unavailable and says why.

### Fixed

- Attaching files to messages works again after reloading the app. Before, it said the server doesn’t accept file uploads until you switched networks. If the network’s file host was briefly unavailable, attaching a file now checks again.
- Experimental: turning encryption off in a direct message now turns it off for both of you, also after the other person was offline. Turning it on again starts a new encrypted chat, also where an earlier version left it on for only one of you.
- Experimental: encrypted files refuse a file key that isn't written exactly as the encryption specification requires, so the web and desktop apps read the same files the same way.
- The app connects to servers that can carry encrypted chats to other IRCord servers. Before, it kept saying it couldn’t reconnect.

## v0.11.0 — 2026-11-28

### New

- Experimental: start an end-to-end encrypted chat in a direct message, on servers whose operator turns encryption on. Only your devices and the other person's can read it. You can verify each other with a security code, approve your other devices with a QR code, and turn encryption off again, which both of you see. Encrypted chats keep files, replies, reactions and edits, and you search them on your own device.
- Server owners can turn encrypted direct messages on or off in Administration → Encryption. Turning it off deletes nothing. When the server configuration sets the mode, the section shows it and why.

## v0.10.1 — 2026-11-26

### New

- The member list now shows each person's avatar frame, as their profile card does.

## v0.10.0 — 2026-11-25

### New

- New messages and the sidebar highlight now move into place, and color changes fade between looks. Mentions, reactions, mention badges, avatar frames and background pictures have short animations. Reduce motion turns them off.

## v0.9.2 — 2026-11-24

### Improved

- Files attached to a message can be kept on the IRC network's file host when the server is set up for it.

## v0.9.1 — 2026-11-24

### Fixed

- Profile pictures from people on other IRCord servers now show instead of their initial.

## v0.9.0 — 2026-11-23

### New

- Messages now show Markdown tables, headings, horizontal rules and task lists as formatted blocks.
- Messages now show Markdown links such as `[release notes](https://example.com)` as their text, with the real address on hover or focus.
- Show Mermaid code blocks in messages as diagrams, which you can open fullscreen or switch back to the source.

### Fixed

- Wait between attempts when chat repeatedly fails to reconnect.

### Improved

- Hide or fold people gaining or losing op, voice and other channel status along with joins and parts.

## v0.8.4 — 2026-11-21

### Fixed

- Apply synced colors and fonts in the desktop app.

## v0.8.3 — 2026-11-21

### Improved

- See the desktop version, bundled frontend, and selected server under Settings → About.

### Fixed

- Make the Windows and Linux window controls use the active theme colors.

## v0.8.2 — 2026-11-21

### Fixed

- Show the sliders for message text size, message spacing, and interface scale in Settings.
- Remove the small white square in the center of the desktop app.

## v0.8.1 — 2026-11-21

### Improved

- Keep scrolling responsive while reading busy channels.
- Show recent messages sooner when you switch back to a busy channel.
- Release video memory sooner after closing previews.

## v0.8.0 — 2026-11-21

### New

- Sign in to a public or self-hosted IRCord server from the desktop app.
- Set up and test desktop notifications from Settings → Device.
- Typed emoticons such as :) :D :P and <3 turn into emoji when you finish the word. Press Backspace right away to keep the text.

### Improved

- The network tabs bar is shorter on desktop, so the tabs sit closer to the conversation.
- Fetch chat history earlier when you scroll toward either end of the loaded messages.
- Load message actions when you use them so scrolling chat history takes less memory.
- Open large channels faster and use less memory when scrolling through media previews.
- Commands that take a nickname suggest people with their picture, status and display name, like the @ list in the message box.
- `/invite` and the channel menu's Invite suggest people who aren't in the channel yet.

### Fixed

- Prevent stale selection highlights when scrolling chat history in the macOS app.
- Show paused video previews in the macOS app.
- Show toolbar tooltips on hover and keyboard focus.

## v0.7.4 — 2026-11-21

### Fixed

- The report link in Settings → About opens the shared IRCord issue tracker.

## v0.7.3 — 2026-11-21

### New

- Settings → About shows the frontend and backend versions and release notes separately.

## v0.7.2 — 2026-11-21

### Improved

- Pressing and holding a message highlights it, and it stays highlighted while its menu is open.

### Fixed

- On phones, long menus scroll instead of squeezing their items until some are cut off.
- On phones, swiping a message to reply keeps the conversation at the newest message, and your reply follows it down once sent.

## v0.7.1 — 2026-11-21

### Improved

- IRCord groups read updates to the server and keeps chat responsive while it refreshes profiles after reconnecting.
- During a long connection problem, the outbox checks less often and checks again as soon as you reconnect.
- On phones, the status bar takes the top bar's color, and the top bar and conversation header are shorter, so more messages fit. Network tabs show their connection dot on the network icon, and networks without an icon get a pattern made from their name.
- Menus have a new look: a raised panel, a soft highlight, icons and red danger actions. Your user menu shows your profile and status at the top.
- On phones, Settings opens on its list of sections, and each section fills the screen under a slim bar with Back. Sliders and choices sit under their names instead of squeezing them. Administration and channel settings work the same way, and every section in all three now has a colored icon. The list shows your current theme, notification level, nickname and number of networks, theme cards are smaller, and Shortcuts is left out, since it needs a keyboard.
- On phones, swipe right anywhere in a conversation to open the conversation list. It follows your finger, and a swipe left closes it.
- On phones, swipe a message to the left to reply to it. Once the reply icon settles and your phone ticks, let go to reply.
- On phones, menus slide up from the bottom with large buttons and quick reactions, including your account menu, the channel + menu and a link's list of posts. Press and hold a message to open its menu, and drag the menu down or tap outside it to close it.
- Everyone signed in can now rename, disable and remove any server emoji. Server owners can limit this to chosen accounts in Administration → Emoji.
- New servers start with no emoji, instead of five built-in ones.
- Each emoji in Settings → Emotes has a menu with Rename, Edit aliases, Disable and Remove.
- Server emoji show as images in the message box, and when you edit a message, as soon as you type `:name:` or pick one. Copying them gives the `:name:` text.

### Fixed

- Messages stay in your outbox through reloads and reconnects until the server confirms them or you remove them.
- IRCord keeps your device indicator through quick reloads and retries profile changes when the server asks it to wait.
- Switching servers returns to the last channel you viewed there, even after reloading IRCord.
- Keyboard shortcuts such as Ctrl/⌘ G for GIFs, and typing anywhere to start a message, work again.
- Link previews draw their generated graphics again; the page's security settings had blocked them.
- "Someone is typing…" no longer covers the bottom of the last message.
- A second click on a menu button, such as the three-dot options button, now closes its menu instead of opening it again.
- On phones, choice lists in commands, such as when a status clears, now open next to the field instead of in the middle of the screen.

## v0.7.0 — 2026-11-18

### New

- Settings → About links to the new IRCord website, ircord.com. Its "Create an account" button opens the sign-up form directly.
- Make your own themes under Settings → Appearance → Your themes: your own colors, a background image behind the conversation or the whole app, and custom CSS, edited beside the live app. Export a theme to a file and import themes from others. If a theme makes IRCord hard to use, it reverts unless you keep it, Shift F8 pauses it, and adding ?safe to the address opens IRCord without it.

## v0.6.1 — 2026-11-17

### Improved

- Servers now limit how much each account can upload, and tell you the limit when you reach it. Files you uploaded but never sent are removed after a day, and your old profile picture is removed when you change it.

## v0.6.0 — 2026-11-16

### New

- When you join the server, pick the channels you want to be in after setting up your profile. Channels the server owners chose for everyone are already joined; suggested ones start ticked. Find the same list later under Featured in Join existing.
- Server owners choose which channels new members are offered, in groups with a short description, under Administration → Welcome. Channel operators can ask for their channel to be listed from its settings, and owners approve, change or decline the request. Members who joined earlier see a notice once and join only what they pick.

### Improved

- The download, copy and open buttons on embeds stay hidden until you point at the embed or move to it with the keyboard, so they no longer cover it. On a touch screen, tap the embed to show them.
- Large files, videos and audio start loading right away and skip to a new point faster, instead of waiting for the whole file to arrive first.
- Reconnecting to a network with large channels is much faster, and rejoins your channels with fewer lines so busy servers are less likely to disconnect you for flooding.
- Busy channels and large workspaces keep up better: new messages, unread counts and people coming online no longer make every visible message redo its work. Your workspace is saved on this device at most once a minute and when you leave or hide the page, and you now see a message if this browser can't save it.
- The server uses less memory when many image links appear at once, and servers without media storage no longer download linked images they cannot preview.

### Fixed

- Choosing "Profile" from a direct message's menu now opens the person's full profile card instead of an empty one.
- Desktop notifications for direct messages now show the sender's picture instead of the IRCord icon.
- Profile pictures from other websites no longer load, so their owners can't see your address or when you are online. Those people show their initial instead.
- Opening an IRC link now asks before it joins a channel.
- Link previews keep working once stored link media is full: the media nobody has opened for the longest time makes room for new previews. A preview that refreshes daily reuses its stored picture instead of saving another copy.
- New accounts see the profile setup again. Opening the app could close it right away and count it as skipped.

## v0.5.0 — 2026-11-15

### New

- Choose "Copy link to message" in a message's menu to link to it. Opening the link goes to that message, even an old one. A pasted link shows who wrote the message, where, when, and how it starts. On the Home network, links to channel, group and direct messages open for everyone who has the message. On networks you added, only you can open the links you make.

## v0.4.1 — 2026-11-15

### Improved

- Read-aloud settings now let you choose WebGPU or API as the voice source and show only that source's settings. Switching keeps the other one's settings.
- Turning on read-aloud now says "Read aloud enabled" in the selected voice, so you can hear that it works.

## v0.4.0 — 2026-11-15

### New

- Bots show a small bot icon on their avatar in member lists, direct messages and profiles. Server owners can mark someone on the server as a bot, or remove the mark, from their menu or profile.
- Read aloud can use a voice model that runs in your browser on WebGPU, with no speech service or API key. Switch on "Voice model on this device" under Settings, Read aloud, choose one of 27 voices, and download the model once (921 MB). An info button beside the switch explains the costs first.

### Improved

- When several people keep the same file from another site offline within a few minutes, IRCord downloads it once, and large files no longer use the server's memory while they download.

### Fixed

- Link previews keep loading and try again when the server is busy, instead of showing as failed. One account can no longer take all the preview capacity from others.

## v0.3.0 — 2026-11-14

### New

- Type `/status` to set an emoji, message, and expiration in the message box. Your avatar menu opens status, away, and profile controls. Statuses also appear below names in member lists and direct messages, including server emoji.
- Profiles can show a status with an emoji that clears on its own, a headline, pronouns, location, time zone, website, languages and interests, plus a banner, a card background, an accent color and an avatar frame. Set them for each server under Settings, Profile, and see them on profile cards.
- Profile cards look the person up on the server: their address, how long they have been connected, when they were last active, whether they use a secure connection, and whether they are an IRC operator. Choose Ask their client to see their client's version, local time and ping.
- Upload custom emoji or discover new ones in Settings, with shortcode editing and a chat preview before adding.
- Search can use a supporting IRC bouncer's history and shows when results come from IRCord's saved history instead.

### Improved

- Slash commands guide you through their arguments with typed inputs, suggestions, and keyboard navigation while keeping the message box at its usual height.
- Link cards, the message box, and audio and video controls use a more compact layout.
- Added the Hibiki color scheme, with a subtle glow along the top of the conversation and a glowing pill for the open conversation, and updated the workspace with pill header controls.
- The message box buttons now run GIF, emoji, attach, then send.
- Search, Inbox, Saved, Drafts and Links open with a large title, the page description beneath it, and the item count in a pill.
- Search shows matching conversations, people and messages in one list instead of separate tabs. Filters are buttons under the search box, and your recent searches appear before you type, so nothing covers the results.
- Inbox and Saved group messages by day, and each Inbox item shows a colored edge for mentions, replies and direct messages.
- Links filters work like Search: type `in:`, `type:`, `host:`, `network:`, `since:` or `until:`, or use the buttons under the box, and each filter becomes a tag you can remove. Cards show picture titles on the picture itself, so cards are only as tall as their text.
- Link cards show how long ago a link was shared, such as "3 days ago", leaving more room for who shared it.
- Download, copy and open buttons on images, videos and link previews appear when you point at or tab to them, so they no longer cover the media. On touch screens they stay visible.
- Notifications appear at the top of the window instead of over the message box.
- The server window folds runs of read markers, joins and quits, away changes and history replays into one row you can open, and hides the server's copies of commands IRCord sent.
- A direct conversation opens with the other person's picture and profile text. Profile cards have a banner in the person's picture and name color, badges for operators, bots and phones, the channels you share as buttons, and their network, account and real name.
- A channel's member button shows how many people are online.
- Channel settings open with the channel's details in one strip and your rank as a badge, and group their switches and mode settings in cards. Ban and exception lists have a clearer add form and empty state. A network's settings group each section in a card, put the hostname and port on one row, explain the secure connection switch, and keep Save in view while you scroll.
- Administration shows backend, account, IRC server and database figures as tiles, with healthy status in green, and lists accounts as cards.
- Settings has a Privacy section with one NSFW switch for every server, embed loading and ignored people. Devices now appear under Account, Read aloud under Notifications, and Chat is renamed Messages.
- Settings shows Saving and Saved in its top bar as changes save, next to the Sync switch for appearance.
- Minimizing or expanding the conversation sidebar sweeps the chat area over it to the left edge and pulls back to reveal the updated sidebar.
- Dates and times follow your browser's regional format, so day and month appear in the order you expect.
- Signing out removes your account's preferences, saved GIFs, recent searches and recent conversations from the device. Unsent drafts and this device's appearance stay.
- Large link previews and slow file downloads can finish instead of stopping after 20 or 30 seconds.

### Fixed

- Direct messages show the other person's picture and online status in the sidebar and header instead of a question mark.
- Text on the Links page no longer overlaps inside a card.
- The GIF and emoji search box shows one focus outline instead of two.
- Profile details line up with their labels.
- Channel mode descriptions no longer run two sentences together.
- Client queries such as VERSION and their replies no longer appear as messages in direct conversations.
- IRCord answers a VERSION query with its name only, instead of naming the server's software and operating system.
- The device list, the account list in Administration and invitation banners now get their intended spacing and layout.
- Link preview cards show their descriptions at the normal size.
- Automatic reads no longer clear newer messages or undo a manual mark as unread.
- Saving profile changes preserves untouched fields updated on another device.
- Animated WebP images and photos with a lot of camera information now show as link previews.
- Notifications arrive on Android when IRCord is open but not in view.
- A link preview that you leave before it loads tries again next time instead of showing as failed.
- Opening IRCord offline shows the app, even after you visited the API reference page.
- A channel's website opens only when it is a web address.
- Removing a network also deletes the history of its conversations that you closed earlier.
- Settings and color options use the same spelling throughout.

## v0.2.0 — 2026-11-14

### New

- Server operators can provide network presets and configure trusted WEBIRC gateways while users can still add custom networks.
- Channel operators and server owners can delete other people's messages, and remove one person's messages from the last hour, day or week in a channel.

### Improved

- You can cancel a file while it uploads, and an upload that stalls now says so.
- Failed messages have larger Retry and Discard buttons, and Discard puts the text back in the message box.
- Leaving a channel from the conversation menu asks first, and clicking a channel name in a message asks before joining a channel you are not in.
- Closing the Add network or Create channel form with Escape or a click outside asks before discarding what you typed.
- Deleting a message is much faster, especially in channels with many IRCord users, and holds up other activity far less while it runs.

### Fixed

- The backend handles malformed server replies without crashing during channel changes.
- History requests no longer time out because other conversations are waiting to catch up.
- Temporary server connection failures retry automatically, and callbacks from closed connections no longer affect replacement connections.
- Choosing a name or channel from the suggestions with the arrow keys or the pointer and pressing Enter now completes it instead of sending the message.
- Error notices now appear above dialogs and the media viewer.
- Files you attach are sent to the conversation you attached them in, even if you open another one while they upload.
- Pressing Enter when you cannot send now says why, and commands such as `/join` and `/part` still run.
- Numbers such as `#265` are no longer links that join a channel.
- Rejoining a channel, messaging a person from a member menu and saving notification settings now report a failure, and notification settings reload.
- History recovery no longer shows a command error when an expired message reference is recovered successfully.
- The development client connects again instead of repeatedly showing Reconnecting.
- Catching up after reconnecting no longer covers new messages with a summary notification.
- Automatic away follows active clients and defaults to 30 seconds, while preserving manual away and saved delay settings.
- Live updates and connection diagnostics no longer fail to open because of a production connection setup error.
- Deleting a multiline message no longer blanks other multiline messages in the server window or removes their attachments.

## v0.1.30 — 2026-11-13

### Improved

- Deleting your account now asks for your current password.
- Changing your password or deleting your account pauses for a while after repeated wrong passwords.
- Signing in on more than 50 devices signs out the device that signed in longest ago.
- After a working connection drops, IRCord reconnects quickly instead of waiting up to 40 seconds.
- Channels with long histories no longer slow down as new messages arrive.

### Fixed

- Links to ordinary pages, such as a GitHub README, a release tag or a Wikipedia article with a dot in its name, show a page preview instead of a file card saying the preview could not be displayed.
- Links with `/files/` in the address, such as shop and website image links, preview normally instead of saying the preview is restricted.
- Messages, quoted replies, search results and the message box in right-to-left languages read and align from the right.
- Screen readers and voice control use the visible text of each button as its name.
- The skip link moves to the main content on pages without a message box.
- Screen readers can move from the Inbox and Search tabs to their results.
- Server connection errors appear above the input instead of covering the server status cards.
- Sign-in protection now applies to each visitor separately, so one visitor can no longer affect anyone else signing in or creating an account.
- Slow link previews no longer fail after about 10 seconds.
- An account deletion that fails part way is retried later and no longer stops the server from starting.
- After IRCord restarts, your networks reconnect even when one network can't be restored or a server is briefly unreachable.
- A network that can't be restored after a restart shows why.
- A network keeps your chosen nickname when the server assigns one that IRCord can't use, so it reconnects after a restart.
- Joining is limited to 100 channels per network, so a network with many channels still reconnects after a restart.

## v0.1.29 — 2026-11-11

### Fixed

- Previously shared profile details are republished after reconnecting when their metadata is missing from the IRC server.

## v0.1.28 — 2026-11-11

### New

- Choose from 17 new pixel-art avatars, including retro heads, critters and objects, when you sign up or in your profile settings.

## v0.1.27 — 2026-11-11

### New

- Mark channels as NSFW, reveal individual blurred previews with a click, or enable NSFW content for a server in Profile settings.

### Improved

- Browser Back and Forward retrace pages, dialogs and tabs, including Settings, Administration and media viewers.
- GIF and emoji buttons make room for your message while you type on mobile, then return when you finish editing.

### Fixed

- Larger animated GIFs now preview correctly, including ones previously rejected by the animation size limit.
- Connection interruptions no longer take focus from the message field; you can keep editing your draft while sending reconnects.
- Reopening the app no longer inherits long reconnect waits from retries made while it was in the background.

## v0.1.26 — 2026-11-11

### New

- Create ordinary channels from the Channels menu, with editable templates for private groups, open discussion and announcements.

### Improved

- Group owners can convert existing group conversations to ordinary channels while keeping their messages, access and channel ownership.

### Fixed

- Typing and scrolling send activity reports at most once every ten seconds, while leaving the page promptly releases active status.

## v0.1.25 — 2026-11-10

### Improved

- New accounts can set up their nickname and profile after registration, with completed or skipped setup remembered across devices.

### Fixed

- Adding a server no longer opens first-time profile setup, and server sign-in settings allow saved passwords to be cleared.
- Profile changes stay on the selected server, including display names, pictures, descriptions and name colors.

## v0.1.24 — 2026-11-10

### New

- Start private group conversations, invite people, share earlier messages, and manage participants without configuring an IRC channel.

### Improved

- Find people by nickname, account name or display name, with consistent suggestions and keyboard selection across people pickers.

### Fixed

- Leave group conversations directly from their menu, with confirmation before leaving.
- Starting a direct message uses the selected IRC network, even when names overlap with users on another network.
- Scrolling back to the newest message clears the Jump to present button, and older message windows keep loading toward the present.
- Instagram galleries use smaller photos when originals exceed the preview size limit.
- Reddit posts use their available video preview instead of a still thumbnail.

## v0.1.23 — 2026-11-10

### New

- View database space, configuration, connection usage, and waiting time in Administration.
- Manage signed-in devices and their notification settings from a dedicated Devices page.

### Improved

- Notifications follow the device you engage with, keep the viewed conversation quiet, and group unread catch-up alerts by conversation.
- Choose whether IRCord opens your last viewed conversation or a selected channel. Direct links and notification taps still open their target.
- Public CNE videos, Issuu documents, legacy CARTO maps and Widgetic compositions have dedicated previews with consistent sizes.

### Fixed

- Switching collection filters no longer shows errors from an old request, and empty result pages stop loading at the correct boundary.
- Turning off appearance sync cancels pending saves and keeps newer local changes marked as unsaved.
- Failed network-icon changes release their temporary image data.
- Returning to the app retries interrupted connections automatically. Persistent connection problems appear above the message input without moving the conversation.
- Switching between search and the member list no longer animates the message column through repeated layout changes.
- Gentle upward swipes stay where you leave them instead of snapping back to the newest message.
- Messages you send glide in at the bottom of the chat and stay fully in view, even when a preview or image loads afterwards. The chat no longer jumps around or stops short of your message.
- When you scroll the chat yourself, with the wheel, keys, a swipe or the scrollbar, new messages and loading content no longer pull it back. The chat also stays put while you hold it, and when you send a message while holding it.
- Returning to IRCord on your phone shows the newest messages when you were following the conversation. If you had scrolled up to read, you stay where you were.

## v0.1.22 — 2026-11-10

### Fixed

- Conversation links, settings fields, file sizes and error messages render correctly in release builds.

## v0.1.21 — 2026-11-10

### New

- Drag channels and favorites into your own order, or use Move up and Move down in their menu. New channels join at the bottom, and Sort A to Z restores name order.
- The first nine channels show their number next to the # sign, matching the Ctrl or ⌘ 1–9 shortcuts.

### Improved

- Instagram photos, galleries and reels, and TikTok videos can use native previews from IRCord's media cache.
- The default appearance follows your device's light or dark setting. Saved choices stay unchanged.
- Conversation, member and search panels slide in and out while the chat resizes smoothly, unless reduced motion is selected.
- Supported media links use previews with Copy link and Open link buttons.
- Linked photos, GIFs and videos can load from IRCord's media cache for 90 days, with expired copies fetched again when needed.
- Uploaded images and profile pictures use smaller display copies when their format supports resizing.
- Linked files are checked before previewing, with file details and an original-link action when a preview is unavailable.
- Website links use standard embedded content when available and an information card otherwise.
- More music, podcast, video and image links have dedicated previews with consistent sizes and Copy link and Open link buttons.
- Image previews can grow wider while fitting the chat column, with known dimensions reserved before loading instead of leaving empty space below.
- Choose whether embedded players load automatically or wait for a click in Chat settings.
- Reddit photos and albums appear in compact galleries, with full-screen browsing and thumbnails for every image.
- Gallery embeds share the background color of other link previews across themes.
- Recent link previews survive page reloads and stay visible while their cached details refresh.
- More previews can load together, and scrolling away cancels requests that are no longer needed.
- Link previews reserve their space before loading, with matching frames for media, players, loading states and errors.
- Single photos and GIFs show inline controls, with a small offline button for uploads. GIFs use the available chat width and stay within 200 pixels in height.
- Clicking a photo or GIF opens the full-screen media viewer, while GIFs still play on hover or keyboard focus.
- Drop several images or videos to send one gallery message, with files kept together in history and offline copies.

### Fixed

- Switching conversations releases old message rows instead of retaining their elements and event handlers.
- Browsing image-heavy conversations no longer retains removed message rows through responsive images in Chromium.
- Scrolling through older history now loads messages in both directions without requiring Jump to present.
- Opening message menus avoids updating every loaded message, and timestamps reuse their date formatters.
- Embedded players wait until scrolling pauses before starting.
- Unmuted videos keep playing when the pointer leaves, and native controls no longer fight hover playback.
- Sending a message no longer shows an error from an interrupted refresh.
- Previews show loading feedback while embedded players open instead of leaving a blank box.
- Saving an offline file no longer makes every media preview reload its saved copy.
- Scrolling past embedded players releases them sooner, while preview details can still load ahead of the visible chat.
- Loading older messages and returning to the latest chat no longer skip messages after live updates, reloads or an offline fallback.
- Scrolling through media-heavy chats releases distant players, keeps preview space stable and starts loading older messages sooner.
- The Jump to present button stays clickable above hovered messages.
- Link previews keep their space while messages are being sent or retried.
- Reddit albums with large animations use their smaller video copies instead of losing the entire preview.
- Button labels no longer remain open after closing settings or toggling a sidebar with the mouse.
- Requests from other websites are rejected before they can change settings or saved GIFs.

## v0.1.20 — 2026-11-09

### New

- Read and search the last seven days of saved messages offline, view downloaded photos, and keep files for longer on this device.
- Interface text, help, errors and accessibility labels are ready for translation, starting with English.

### Improved

- Shared links show page-specific previews without including private conversation details.
- Font choices use local font assets and matching fallbacks, including before the app finishes opening.
- Profile pictures, network icons, emoji, link posters and thumbnails have consistent loading and sizing.
- Dates, times, counts and shortcut labels follow the interface language, while keeping your clock and keyboard preferences.
- Check connection status and latency at the bottom of the conversation list, and open server details from the indicator.
- Review message editing support and collapse capabilities, IRCord extensions, and server settings in the Server panel.
- Restore your workspace from this device, catch up on missed changes, and keep recent messages current when reconnecting.
- Switch networks from tabs across the top, with profile and settings controls beside them, a compact conversation list, and a clearer chat panel.
- Collapse the conversation list into an icon rail with numbered channels and your direct messages. Use Ctrl or Command plus 1–9 to switch channels on the current network.
- Open Search, Inbox, Saved, Drafts and Links as pages with clearer previews, simpler filters, and browser history support.
- Scale text, icons, spacing and panels in Appearance without changing message text; message settings are now grouped under Chat.
- Narrow message search by sender, mention, channel, content type, or date. Pick filters from suggestions or the Filters dialog. Recent searches stay on this device.
- Search stored history with filters alone, and load older matching messages from Search or a conversation's search panel.
- Search the current conversation from its header, with results beside the chat. Use the same filters or widen the search to everywhere.
- Browse link previews, open photos and videos full screen, play videos inline, and choose channels and content types from searchable menus. GIFs play while you hover over them.
- Review connection status, latency for each hop, TLS certificate details and security grades, and server capabilities beside the log.
- Read-aloud controls appear in the top bar after you set up a speech service.
- Zoom photos with labeled controls in the full-screen viewer.
- Text, links and control boundaries are easier to read across appearance schemes, including muted conversations and ignored names.
- Reach conversation, network and message actions from the keyboard, with checked menu choices, clearer unavailable-action explanations and named unread, mention and presence states.
- Screen readers hear one throttled update for new messages, without repeating loaded history, and can find conversation headings and date boundaries.
- Notices stay visible longer and pause while hovered or focused; error notices can stay until dismissed.

### Fixed

- Live connection logs now stop when a session expires or is revoked, and keep the device's last-seen time current.
- Mobile, foldable, and tablet layouts keep inputs aligned, page controls visible, and server details accessible.
- Workspace pages stay open after a reload when the previously selected conversation has closed.
- Sign-in and sign-up explain invalid fields and focus the first one, including blank usernames and unavailable names.
- Reaching the message box from the keyboard shows a neutral focus indicator; clicking in and typing keep its plain appearance.

## v0.1.19 — 2026-11-09

### New

- Settings › About now lists the people who build IRCord.
- Type /afk or /brb, with an optional reason, to show everyone on IRC that you are away from your keyboard or right back. Your next message marks you back, as does /back. Your away message now also shows under your name and on profiles.

### Fixed

- Logging out on your last signed-in device now takes you off IRC, and you stay off until you sign in again, even when IRCord restarts. While another device is still signed in, you stay connected.
- IRCord no longer rejoins a channel you were kicked from when it reconnects. The channel shows who kicked you and why, with a Rejoin button.
- Your name no longer disappears from your new messages and the member list after the app opens its offline copy. This happened when you reloaded while IRCord was restarting, and only another reload brought your name back.

## v0.1.18 — 2026-11-09

### New

- Change your keyboard shortcuts in Settings › Shortcuts: give an action other keys, remove keys or reset to the defaults. New shortcuts move between networks, jump to the first unread or newest message, and focus the message box. Your shortcuts follow your account.
- Add bans, exceptions, invite exceptions and quiets by choosing someone from the channel and checking what to match them by: nick, username, host or, where the network supports it, their account. The mask itself is still there to read or edit under Advanced.

### Improved

- Theme, font and message-layout choices in Settings now support arrow-key navigation, with consistent form controls across sections.
- Buttons, fields and error messages now have consistent styling across sign-in, network setup, dialogs, message actions and administration.
- Dialogs, right-click menus, dropdowns and tabs now share consistent keyboard behavior: type a letter to jump to a menu item or option, and use the arrow keys to switch tabs.
- Toolbar buttons in the header, network list, sidebar and composer show their label in a tooltip when you hover over or tab to them.
- Your nick counts as a mention only with an @ in front, such as @alice, so messages that only name you no longer highlight or notify you. To be notified when people type your nick without the @, add it to your highlight words. Tab completion now adds the @.

### Fixed

- The toolbar that appears when you hover over a message is no longer partly hidden behind the message or image above it.
- Warnings in network setup and sign-in, such as a nickname the network will refuse, now show in red.
- On phones and small screens, the sign-in and sign-up forms scroll, and the field you're typing in stays visible above the keyboard, there and in dialogs.
- Typing a message keeps the composer's neutral border instead of adding a colored outline.
- Pinching a photo in the full-screen viewer now zooms the photo instead of the whole app. Drag to move around a zoomed photo, and double-tap or double-click to zoom in or back out. On a computer, a trackpad pinch, Ctrl and the scroll wheel, or the + and - keys also zoom, and 0 resets.

## v0.1.17 — 2026-11-08

### New

- Use `@here` or `@channel` (everyone in the channel who isn't away), `@everyone`, or `@owner`, `@operator` and `@voiced` to notify a group at once; they show as mention pills and are offered when you type `@`. Channel operators choose in Channel settings who may use `@here`, `@channel` and `@everyone`: anyone, operators only (the default) or nobody.

## v0.1.16 — 2026-11-08

### New

- Pick a profile picture from 32 anime-style avatars when you sign up or in your profile settings, or upload your own; sign-up suggests one based on your username.

## v0.1.15 — 2026-11-08

### New

- Have messages that mention you read aloud: set up an OpenAI-compatible text-to-speech service under Settings → Read aloud, then switch it on with the speaker button beside Settings.
- Hide the network list and the conversation list with the buttons at the top left, and collapse Favorites, Channels or Direct messages by clicking their heading; each device remembers your choice.
- Start a line with `> ` to show it as a quote, or `>>> ` to quote the rest of your message, as in Discord.

### Improved

- Link previews appear at their final size, so the chat no longer jumps as cards, posts and players load; posts from X and Bluesky open in full from a fixed-size preview.
- Notification settings now show at a glance whether notifications work on this device, with one button to turn them on or repair them, and phones and tablets offer an optional setup you can dismiss (including Home Screen help on iPhone and iPad).

### Fixed

- Send test in notification settings now notifies only the device you're on, and says so when that device isn't set up for push.
- While you read back through a channel, the new-messages button counts only messages that arrived after you scrolled up, not older history loading above.
- In most browsers, moving the pointer off a playing GIF now pauses it on the frame it reached, and it carries on from there next time, for GIFs from the picker and from Giphy, Tenor and Imgur.

## v0.1.14 — 2026-11-08

### New

- Slap someone with `/slap nick`: everyone sees you slap them around a bit with a large cucumber.
- Reddit, Instagram and TikTok posts can show photos, videos and albums directly in chat, with embedded widgets for other sites and when direct media is unavailable.
- Server owners can view service status and manage server ownership in the new Administration panel.
- Type /ignore with a nickname to hide someone's messages, /unignore to bring them back, or /ignore alone to see who you're ignoring.

### Improved

- In the Links view, pick several channels at once, and narrow links to one site or to the days they were posted.
- Busy channels use far less data: a new message no longer resends the whole member list to every device you have open.
- Reddit, Instagram and TikTok cards take the shape of their photo or video, show who posted them, and let you swipe through albums; photos open in a full-screen viewer.
- TikTok videos play right in the chat instead of in TikTok's own player.
- Direct image links and uploads show labeled previews; GIFs and videos wait for hover or explicit playback, with downloads available.

### Fixed

- Links in someone's About you text are clickable in their profile and open in a new tab.
- Scrolling through a channel full of links and embeds no longer jumps around while previews load.
- Ordinary web pages can show link cards, and unavailable or restricted posts explain why their previews could not load.
- Link cards keep small thumbnails beside the text and avoid repeating the original link beneath the embed.
- GitHub cards show repository and issue context, and embedded players respect the height requested by their provider.
- YouTube embeds receive the site identification they require instead of failing with player configuration error 153.
- Paging through a gallery keeps its height steady, including when one item cannot load; other items remain available.
- Responsive embeds keep the layout supplied by their provider instead of leaving empty space beneath videos.
- CNN video players load when clicked, keeping their advertising scripts idle while you read the conversation.
- Resolved links are reused for up to seven days, refreshed sooner when signed media expires; loading previews preserve your reading position and retries show their progress.

## v0.1.13 — 2026-11-08

### New

- Find every link posted in a channel, or across all your channels, in the new Links view, and jump straight to the message that shared it.
- Lists show as lists: start lines with `-`, `*` or `1.` (indent to nest), or paste a list copied from a web page and it arrives ready to send.
- When you step away, only the device you used last is notified at first, and every device a few minutes later with one reminder of what's still unread. Set both delays in Settings → Notifications.
- Other people on IRC see you as away after a while with no IRCord device connected, and back as soon as you return. You can turn this off in Settings → Notifications.
- People using IRCord on a phone or tablet show that device in place of their presence dot.
- Edit your own messages: use the pencil or the message menu, or press Up in an empty message box. Edited messages show “(edited)” with their earlier versions, and people on other IRC apps see your correction as a new line.

## v0.1.12 — 2026-11-08

### New

- Browse every image and GIF posted in a channel in its new gallery.
- Channels you create on the IRCord network are registered to your account automatically. You can turn this off in Settings → Networks.
- Channel registration forms suggest the accounts of people in the channel.
- On servers with media hosting turned on, images and videos linked in messages load from IRCord's own copy, so the site they came from never sees you. They show a loading state while the copy is prepared, and an explanation if it was removed or can't be loaded.
- Ban and exception lists explain what each entry does, show the exact mask that will be added and warn about masks that would match too many people.

### Improved

- Deleted messages now disappear from the timeline; replies that quoted them still show the quote as deleted.
- The time of joins, parts and other events now sits before the event instead of at the far right.
- Channels and favorites are sorted by name in the sidebar.
- The user panel, message box and a new member search share one look, and search now sits above the member list.
- Connection dots next to a network only appear when something is wrong.
- "Who's typing" now shows just above the message box, which sits closer to the bottom of the window.
- Deleting your IRCord account now retires its username for good and also removes its account on the network.

### Fixed

- Pressing Enter sends your message when a mention or channel name is already typed out, instead of completing it again.
- The mention list closes once a completed name is followed by a space.
- The timeline keeps following the conversation when the keyboard opens or the message box grows.
- Reconnecting no longer posts a fresh "joined" notice for every channel you never left.
- Your name and avatar no longer get wiped or replaced when another IRCord server signs in to the same network account.
