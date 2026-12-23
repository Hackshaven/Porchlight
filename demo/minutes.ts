// The made-up email, recordings and minutes in the demo's board room. The meeting is the one 79 days
// ago in samples.ts, so what's said here matches the decisions and projects there.

/** Waits in the visitor's own inbox: an email a director forwarded. */
export const SAMPLE_EMAIL = `Here is the third pump bid we were waiting for.

---------- Forwarded message ---------
From: Harbor Aquatics (sample) <bids@example.org>
Subject: Fountain pump bid
To: Casey <casey@example.org>

Hi Casey,

Thank you for your patience. Our price to replace the pond fountain pump is $2,780. That covers a 1 horsepower pump, new wiring from the control box, and a three-year warranty on parts and labor.

We could start ten days after you approve it. The price is good for 60 days.

Jordan Lee at 4 Orchard Lane let us in through the side gate when we measured. Please tell them thank you. Their number is 555-0142.

Harbor Aquatics (sample)`;

/** Also in the inbox: a short recording, as a recorder's app exports it. */
export const SAMPLE_WALK = `00:00:03 Speaker 1
Okay, we're at the green. So this is the big maple you marked.

00:00:09 Speaker 2
Right. Two dead limbs over the path. I'd take those first, before the wind picks up.

00:00:21 Speaker 1
Is that inside the $5,100?

00:00:25 Speaker 2
It is. The proposal covers every tree with a tag, and this one is number 14.

00:00:41 Speaker 1
Good. Alex Kim asked whether you'd need to come through the yard at 16 Maple Court.

00:00:49 Speaker 2
No, we can reach it from the path. We need two dry days in a row, and I'd like a week's notice.

00:01:02 Speaker 1
Then I'll tell the owners on Orchard Lane once you pick the days.`;

export const SAMPLE_WALK_TITLE = 'Walk with the tree company';

/** Filed with the last meeting, with the owner's name already taken out. */
export const SAMPLE_TRANSCRIPT = `[0:06] Riley: Good evening, everyone. It's 6:04, so let's start. I have Casey and Morgan here, so all three of us, and that's a quorum. The manager is on too.
[0:31] Casey: Hi, all.
[0:52] Riley: First is last quarter's minutes. Any changes?
[1:05] Morgan: None from me. I move to approve them as written.
[1:11] Casey: Second.
[1:14] Riley: All in favor? Aye. Morgan? Casey? Okay, that's three, so they pass.
[2:20] Riley: Next, winter pruning. Casey, you had the proposal.
[2:31] Casey: Example Tree Care came back at $5,100 for the trees they tagged. It's about 40 trees. They'd do it when the leaves are down.
[3:15] Morgan: Is that more than last year?
[3:20] Casey: A little. Last year was $4,800, and that was fewer trees.
[4:02] Riley: It's in the budget. Do I have a motion?
[4:08] Casey: I move that we approve the Example Tree Care proposal for $5,100.
[4:15] Morgan: Second.
[4:18] Riley: All in favor? Three to nothing. That passes. Casey, will you set the dates with them and tell owners?
[4:31] Casey: Yes. I'll do that before the end of the month.
[6:10] Riley: The fountain. It quit in late summer.
[6:18] Property manager: We have one bid in hand, from Pondside Pumps at $2,400. A second one is on the way.
[6:40] Morgan: I'd rather see three. It's a pump we'll live with for ten years.
[6:52] Casey: Same.
[6:55] Riley: Then let's wait for a third bid and decide next time. Everyone okay with that? Good. Can you ask one more company?
[7:09] Property manager: I will. I'll have it for the next packet.
[8:30] Riley: The website. I've got drafts of the welcome page and the request form. I need two owners to try them.
[8:52] Morgan: [name removed] offered to help with that at the picnic.
[9:01] Riley: Perfect. I'll ask.
[10:14] Riley: Any owner comments? No? Then we're done. Next one is in three months, same time.
[10:26] Morgan: Move to adjourn.
[10:29] Casey: Second.
[10:31] Riley: Thanks, everyone. It's 7:12.`;

export const SAMPLE_DETAILS = {
  time: '6:04 PM', place: 'Online',
  present: 'Riley, President\nCasey, Treasurer\nMorgan, Secretary\nProperty manager\n2 owners',
  absent: '', ended: '7:12 PM', next: '',
};

/** The draft an AI wrote from that transcript, with its notes for whoever checks it. */
export const SAMPLE_MINUTES = `# Call to order
- Riley called the meeting to order at 6:04 PM. All three directors were present, which made a quorum. [0:06 to 3:15]

# Last quarter's minutes
! Motion to approve the minutes as written, by Morgan, seconded by Casey. Passed, 3 to 0. [0:06 to 3:15] [check: the motion and the vote]

# Winter tree pruning
- The board reviewed a proposal from Example Tree Care for about 40 trees. Last year's work cost $4,800 for fewer trees. [0:06 to 6:18]
! Motion to approve the Example Tree Care proposal for $5,100, by Casey, seconded by Morgan. Passed, 3 to 0. [3:15 to 6:18] [check: the motion and the vote]
> Casey: set the dates with the tree company and tell owners before the end of the month. [3:15 to 6:18]

# Pond fountain pump
- The board has one bid, from Pondside Pumps for $2,500, and a second one is on the way. [6:18 to 10:14] [check: $2,500 not heard there]
! Agreed by consensus to wait for a third bid and decide at the next meeting. [6:18 to 10:14] [check: how the board decided]
> Property manager: ask one more company for a bid in time for the next packet. [6:18 to 10:14]

# Website
- Drafts of the welcome page and the request form are ready for two owners to try. [6:18 to 10:14]
> Riley: ask an owner who offered to help. [6:18 to 10:14]`;

/** An older email, already filed with the fountain project. */
export const SAMPLE_FILED_EMAIL = `The pump on hand can't be repaired. The motor housing is cracked, and the maker stopped selling the part.

A new 1 horsepower pump fits the same mount, so the wiring can stay. Our price is $2,400 with a two-year warranty.`;
