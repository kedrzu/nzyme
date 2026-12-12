/** The chats a WhatsApp source reads when it reads only some: groups by name, one-to-one chats by WhatsApp ID. */
export interface WhatsAppChats {
    groups: string[];
    people: { name: string; jid: string }[];
}
