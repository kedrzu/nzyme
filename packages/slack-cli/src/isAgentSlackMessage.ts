/** The authorship fields of a Slack message that {@link isAgentSlackMessage} reads. */
export interface SlackMessageAuthorship {
    user?: string;
    app_id?: string;
}

/**
 * Whether a message is one the agent posted through this CLI: written by the token owner (`user`),
 * and sent through the API rather than from a Slack client (`app_id` is present — a message the
 * developer types by hand has none). The agent and the developer share one Slack account, so the
 * author id alone cannot tell them apart; `app_id` can. Both fields are set by Slack, never by the
 * text, so no wording, signature or model name the message carries changes the answer.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function isAgentSlackMessage(message: SlackMessageAuthorship, ownerId: string): boolean {
    return message.user === ownerId && !!message.app_id;
}
