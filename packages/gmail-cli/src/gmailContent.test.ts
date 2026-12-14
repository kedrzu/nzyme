import { expect, test } from 'bun:test';

import type { gmail_v1 } from '@googleapis/gmail';

import { draftBodyToMarkdown, processEmailContent } from './gmailContent.js';

test('a reply renders as Markdown without the quoted history', () => {
    const payload = htmlPayload(
        '<div dir="ltr"><p>Yes, <b>Tuesday</b> works.</p></div>' +
            '<div class="gmail_quote"><div class="gmail_attr">On Mon, Jan <jan@x.pl> wrote:</div>' +
            '<blockquote class="gmail_quote"><p>Can we meet this week?</p></blockquote></div>',
    );

    const { body } = processEmailContent({ payload, subject: 'Meeting' });

    expect(body).toBe('Yes, **Tuesday** works.');
});

test('a plain-text reply drops the quote and the signature', () => {
    const payload = textPayload(
        [
            'Yes, Tuesday works.',
            '',
            'On Mon, 28 Sep 2026 at 10:15, Jan <jan@x.pl> wrote:',
            '> Can we meet this week?',
            '',
            '-- ',
            'Jan Kowalski',
        ].join('\n'),
    );

    const { body } = processEmailContent({ payload, subject: 'Meeting' });

    expect(body).toBe('Yes, Tuesday works.');
});

test('answers written between the quoted lines of a Gmail reply stay, the quoted lines and older history go', () => {
    const payload = htmlPayload(
        '<div dir="ltr">Answers inline.</div><br>' +
            '<div class="gmail_quote gmail_quote_container">' +
            '<div dir="ltr" class="gmail_attr">On Mon, Dec 7, 2026 at 10:00 AM Frank &lt;<a href="mailto:frank@x.com">frank@x.com</a>&gt; wrote:<br></div>' +
            quote('<div dir="ltr">1. Payment in 30 days?</div>') +
            '<div>No, 45 days.</div>' +
            quote('<div dir="ltr">2. Liability cap?</div>') +
            '<div>See the attached markup.</div>' +
            quote(
                '<div dir="ltr">Thanks, Frank</div>' +
                    '<div class="gmail_quote"><div class="gmail_attr">On Sun, Dec 6, 2026 Me wrote:</div>' +
                    quote('Draft attached.') +
                    '</div>',
            ) +
            '</div>',
    );

    const { body } = processEmailContent({ payload, subject: 'Re: Contract' });

    expect(body).toBe('Answers inline.\n\nNo, 45 days.\n\nSee the attached markup.');
});

test('a plain-text reply keeps the answers written between its quoted lines', () => {
    const payload = textPayload(
        [
            'Answers below.',
            '',
            'On Mon, 7 Dec 2026 at 10:00, Frank <frank@x.com> wrote:',
            '> 1. Payment in 30 days?',
            '',
            'No, 45 days.',
            '',
            '> 2. Liability cap?',
            '',
            'See the attached markup.',
            '',
            '> Thanks, Frank',
        ].join('\n'),
    );

    const { body } = processEmailContent({ payload, subject: 'Re: Contract' });

    expect(body).toBe('Answers below.\n\nNo, 45 days.\nSee the attached markup.');
});

test('a Gmail forward shows the note, the original header and the forwarded body', () => {
    const payload = htmlPayload(
        '<div dir="ltr">FYI, see below.<br><br>' +
            '<div class="gmail_quote gmail_quote_container"><div dir="ltr" class="gmail_attr">' +
            '---------- Forwarded message ---------<br>' +
            'From: <strong class="gmail_sendername" dir="auto">Frank Spiegel</strong> ' +
            '<span dir="auto">&lt;<a href="mailto:frank@x.com">frank@x.com</a>&gt;</span><br>' +
            'Date: Mon, Dec 7, 2026 at 10:00 AM<br>Subject: Contract<br>' +
            'To: Me &lt;<a href="mailto:me@x.com">me@x.com</a>&gt;<br></div><br><br>' +
            '<div dir="ltr">Here is the redline.</div></div></div>',
    );

    const { body } = processEmailContent({ payload, subject: 'Fwd: Contract' });

    expect(body).toBe(
        [
            'FYI, see below.',
            '',
            '---',
            '**Forwarded Email**',
            'From: Frank Spiegel <frank@x.com>',
            'To: Me <me@x.com>',
            'Date: Mon, Dec 7, 2026 at 10:00 AM',
            'Subject: Contract',
            '',
            'Here is the redline.',
        ].join('\n'),
    );
});

test('the signature Gmail inserts is dropped when a draft is read back', () => {
    const payload = htmlPayload(
        '<div dir="ltr"><p>Draft text</p><br clear="all"><div><br></div>' +
            '<span class="gmail_signature_prefix">-- </span><br>' +
            '<div dir="ltr" class="gmail_signature"><b>Michał</b></div></div>',
    );

    expect(draftBodyToMarkdown(payload)).toBe('Draft text');
});

test('attachments are listed and flagged inline only when the HTML references their cid', () => {
    const payload: gmail_v1.Schema$MessagePart = {
        mimeType: 'multipart/mixed',
        parts: [
            htmlPayload('<p><img src="cid:logo123"></p>'),
            attachmentPart('1', 'logo.png', '<logo123>'),
            attachmentPart('2', 'report.pdf', '<report456>'),
        ],
    };

    const { attachments } = processEmailContent({ payload, subject: 'Files' });

    expect(attachments.map(a => [a.partId, a.filename, a.inline])).toEqual([
        ['1', 'logo.png', true],
        ['2', 'report.pdf', false],
    ]);
});

function htmlPayload(html: string): gmail_v1.Schema$MessagePart {
    return { mimeType: 'text/html', body: { data: Buffer.from(html).toString('base64url') } };
}

/** A quoted part of a Gmail reply, styled as Gmail writes it. */
function quote(html: string) {
    return (
        '<blockquote class="gmail_quote" style="margin:0px 0px 0px 0.8ex;border-left:1px solid rgb(204,204,204);padding-left:1ex">' +
        html +
        '</blockquote>'
    );
}

function textPayload(text: string): gmail_v1.Schema$MessagePart {
    return { mimeType: 'text/plain', body: { data: Buffer.from(text).toString('base64url') } };
}

function attachmentPart(partId: string, filename: string, contentId: string): gmail_v1.Schema$MessagePart {
    return {
        partId,
        filename,
        mimeType: 'application/octet-stream',
        headers: [{ name: 'Content-ID', value: contentId }],
        body: { attachmentId: `gmail-${partId}`, size: 10 },
    };
}
