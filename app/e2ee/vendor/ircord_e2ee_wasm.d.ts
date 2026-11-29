/* tslint:disable */
/* eslint-disable */

/** Where the page keeps one device's state blob. `save` receives a fresh
 * copy it may keep, and must replace the previous blob atomically. The blob
 * holds secret keys and the message ratchets: the write must be durable
 * before the page sends any line or commit that the same call returned, or a
 * restart can reuse spent keys and fork the group. With an asynchronous
 * store such as IndexedDB, keep `save` cheap (remember the blob) and await
 * the write before transmitting. */
export interface StateStore {
    load(): Uint8Array | null | undefined;
    save(state: Uint8Array): void;
}

/** What a server returned about one account, as it arrived: a key
 * directory entry or a key package claim. `null` or `undefined` in its
 * place means the server did not answer. The server's device labels are
 * not passed: each device is the one its own certificate names. */
export interface AccountAnswer {
    identityKey?: Uint8Array | null;
    deviceList?: Uint8Array | null;
    keyPackages?: Uint8Array[];
    /** This account only: the device certificates its directory shows. */
    certificates?: Uint8Array[];
}



/**
 * A passkey prompt's result that a page handed to this app with the
 * hand-off secret the app expected.
 */
export class E2eeAuthenticatedUnlock {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    /**
     * The passkey's credential ID, the passkey the wrap is for.
     */
    readonly credentialId: Uint8Array;
}

/**
 * One device: its keys, trust store and groups.
 */
export class E2eeDevice {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Re-pins `account` after a reset. Returns the ids of the direct
     * messages it forgot, which a new group replaces.
     */
    acceptIdentityChange(account: string, identity_key: Uint8Array | number[]): Array<any>;
    /**
     * Adds devices from the server's answers about their accounts,
     * `[{ account, answer }]`: every device `admit` lets in that the
     * conversation lacks. Throws `not-admitted` when there is nothing to
     * add. Returns the commit with `added` and `admissions`.
     */
    addDevices(group_id: string, answers: Array<any>, now_ms: number): any;
    /**
     * The admins present in a group now: `[{ account, identityKey }]`.
     */
    admins(group_id: string): Array<any>;
    /**
     * Which devices of `account` may be in this device's conversations,
     * from the server's `answer` about it. Records a list that checks.
     * Returns `{ account, list: { state, counter?, reason? },
     * identityChange?, devices, ready, held: [{ device?, why }], work:
     * [{ groupId, add, remove, role, addDue, removeDue }] }`; for each due
     * `work` item, claim and call `addDevices`, or call `removeUnlisted`.
     */
    admit(account: string, answer: any, now_ms: number): any;
    /**
     * Records the list an approver handed over, or the account record
     * carried, verified under this account's identity key. Call it after
     * the certificate and before the first `nextDeviceList` or `admit` of
     * this account; until then a list that leaves this device out is
     * refused as `unanchored`.
     */
    anchorDeviceList(list: Uint8Array | number[]): void;
    /**
     * Tries the candidate commits for the current epoch in position order
     * and applies the first one the core accepts. Returns `{ accepted,
     * rejected }`: `accepted` is `undefined` or `{ index, own: true, epoch }`
     * or `{ index, own: false, applied }`; `rejected` is `[{ index, code,
     * message }]`.
     */
    applyCandidates(group_id: string, candidates: Array<any>): any;
    certificateRequest(): Uint8Array;
    /**
     * Certifies another device of this account, and remembers it for the
     * lists this device signs during the next day. Needs the identity key.
     */
    certifyDevice(request: Uint8Array | number[], now_ms: number): Uint8Array;
    confirmCommit(group_id: string): void;
    /**
     * Every conversation: `[{ kind: "dm", groupId, peer }]` and
     * `[{ kind: "group", groupId, settings }]`.
     */
    conversations(): Array<any>;
    /**
     * The first device of an account: makes a new identity key.
     */
    static createAccount(store: StateStore, account: string): E2eeDevice;
    /**
     * A further device of an account, waiting for a certificate.
     */
    static createDevice(store: StateStore, account: string): E2eeDevice;
    /**
     * `createFromPasskey` with a passkey prompt that a browser page handed
     * to this app (`E2eeHandoffKey.open`). The wrap must be of its passkey.
     */
    static createFromHandoff(store: StateStore, account: string, wrap: Uint8Array | number[], unlock: E2eePasskeyUnlock, identity_key: Uint8Array | number[]): E2eeDevice;
    /**
     * A further device of an account, added with a passkey: opens the
     * passkey's copy of the identity key (`wrap`) with the passkey's PRF
     * output, and certifies itself. `identityKey` is the key the directory
     * publishes for the account. Nothing is saved unless it succeeds.
     */
    static createFromPasskey(store: StateStore, account: string, wrap: Uint8Array | number[], prf: Uint8Array | number[], identity_key: Uint8Array | number[]): E2eeDevice;
    /**
     * Starts a group with the people picked, from the server's answer
     * about each (`[{ account, answer }]`) and about this account. A
     * person with nothing ready is left out and reported in `admissions`;
     * throws `not-admitted` when no one is ready. Returns `{ groupId,
     * settings, members, welcome, added, admissions }`; the Welcome goes
     * to every added account.
     */
    createGroup(title: string, people: Array<any>, own: any, now_ms: number): any;
    discardCommit(group_id: string): void;
    /**
     * Encrypts plain text with a new message id. Returns `{ id, tags }`.
     */
    encryptText(group_id: string, text: string): any;
    /**
     * Encrypts a payload given as JSON. Returns the tag values, one per line.
     */
    encrypt(group_id: string, payload_json: string): Array<any>;
    epochAuthenticator(group_id: string): Uint8Array;
    epoch(group_id: string): number;
    /**
     * The state blob as last saved.
     */
    exportState(): Uint8Array;
    forgetGroup(group_id: string): void;
    /**
     * `{ title, creator, admins }` of a group.
     */
    groupSettings(group_id: string): any;
    /**
     * `[{ groupId, peer }]`.
     */
    groups(): Array<any>;
    handOver(group_id: string, account: string): any;
    installCertificate(certificate: Uint8Array | number[]): void;
    /**
     * Installs the identity key that a code approval handed over (the
     * handover's `identity`), after the certificate.
     */
    installIdentity(sealed: Uint8Array | number[]): void;
    isActive(group_id: string): boolean;
    isGroup(group_id: string): boolean;
    joinDm(welcome: Uint8Array | number[]): any;
    /**
     * Joins a group from a Welcome. Returns `{ groupId, settings, members,
     * inviter, identityChanges, rejoined }`.
     */
    joinGroup(welcome: Uint8Array | number[]): any;
    /**
     * `count` single-use key packages, as an array of `Uint8Array`.
     */
    keyPackages(count: number): Array<any>;
    lastResortKeyPackage(): Uint8Array;
    /**
     * Removes an account's devices and adds the ones `admit` lets in from
     * the server's answer, in one commit: letting a person who started
     * fresh back in. Needs an admin, who accepted the identity change.
     */
    letBackIn(group_id: string, account: string, answer: any, now_ms: number): any;
    members(group_id: string): any;
    /**
     * What to do about this account's device list, from the server's
     * answer about this account (its directory: list and certificates).
     * Returns `{ step: "publish", list, counter }` (upload it; on a refused
     * counter read again and call again), `{ step: "current" }`, `{ step:
     * "signed-out" }`, `{ step: "held", reason }` or `{ step: "not-yet" }`.
     */
    nextDeviceList(own: any, now_ms: number): any;
    /**
     * Opens the account record, and anchors the list it carries. Returns
     * `{ counter, json, listStale }`; seal the record again when
     * `listStale` is set.
     */
    openAccountRecord(record: Uint8Array | number[]): any;
    /**
     * Opens the device whose state `store.load()` returns.
     */
    static open(store: StateStore): E2eeDevice;
    /**
     * Pins a key from the key directory on first use. Returns `first-seen`,
     * `pinned` or `verified`; throws `identity-changed` on a mismatch.
     */
    pinIdentity(account: string, identity_key: Uint8Array | number[]): string;
    /**
     * `{ identityKey, verified }` for a pinned account, or `undefined`.
     */
    pin(account: string): any;
    processCommit(commit: Uint8Array | number[]): any;
    /**
     * Answers a rejoin request that arrived from `ircAccount`.
     */
    readmit(group_id: string, request: Uint8Array | number[], irc_account: string): any;
    /**
     * Decrypts one `+ircord/e2ee` tag value. An `own` result is not
     * authenticated and must not change any state on the page. Returns
     * `{ kind: "message", groupId, sender, payload }` (payload as JSON text),
     * `{ kind: "partial", groupId, have, of }` or `{ kind: "own", groupId }`.
     */
    receive(tag_value: string, irc_account: string): any;
    /**
     * A signed request to be let back into a group this device lost step
     * with, for the conversation to see.
     */
    rejoinRequest(group_id: string): Uint8Array;
    /**
     * Removes every device of the given accounts. Needs an admin.
     */
    removeAccounts(group_id: string, accounts: Array<any>): any;
    /**
     * Removes the devices of `account` that its newest checked list no
     * longer names.
     */
    removeUnlisted(group_id: string, account: string): any;
    /**
     * Seals the account record's JSON text, with the next counter. Changes
     * nothing: open the record the server keeps once it accepted this one.
     */
    sealAccountRecord(json: string): Uint8Array;
    /**
     * Seals the identity key to the device that made a certificate
     * request, for a code approval's handover. Needs the identity key.
     */
    sealIdentityFor(request: Uint8Array | number[]): Uint8Array;
    /**
     * Seals the identity key under the output of a passkey prompt that a
     * page handed to this app with the hand-off secret it expected
     * (`E2eeHandoffKey.openWithSecret`), as the wrap of its passkey. Needs
     * the identity key. Changes nothing.
     */
    sealPasskeyWrapFromHandoff(unlock: E2eeAuthenticatedUnlock): Uint8Array;
    /**
     * Seals the identity key under a passkey's PRF output for the server.
     */
    sealPasskeyWrap(credential_id: Uint8Array | number[], prf: Uint8Array | number[]): Uint8Array;
    /**
     * `{ digits, qr }` for verifying `peer`.
     */
    securityCode(peer: string): any;
    selfUpdate(group_id: string): any;
    setAdmin(group_id: string, account: string, admin: boolean): any;
    setGroupTitle(group_id: string, title: string): any;
    setTagBudget(chars: number): void;
    setVerified(account: string, verified: boolean): void;
    /**
     * The person signed out a device of this account here (hex id): the
     * lists this device signs leave it out.
     */
    signOut(device_id: string): void;
    /**
     * Starts a DM from the server's answers about the peer and about this
     * account. Throws `not-admitted` (with `admissions`) when no device of
     * the peer may be added. Returns `{ groupId, peer, commit, welcome,
     * groupInfo, added, admissions }`.
     */
    startDm(peer: string, theirs: any, own: any, now_ms: number): any;
    /**
     * `unlockWithPasskey` with a passkey prompt that a browser page handed
     * to this app.
     */
    unlockWithHandoff(wrap: Uint8Array | number[], unlock: E2eePasskeyUnlock, identity_key: Uint8Array | number[]): void;
    /**
     * Takes the identity key from a passkey's copy, on a device waiting for
     * a code (it then certifies itself) or one approved without the key.
     */
    unlockWithPasskey(wrap: Uint8Array | number[], prf: Uint8Array | number[], identity_key: Uint8Array | number[]): void;
    readonly account: string;
    readonly certificate: Uint8Array | undefined;
    readonly deviceId: string;
    readonly deviceKey: Uint8Array;
    readonly holdsIdentity: boolean;
    readonly identityKey: Uint8Array | undefined;
    /**
     * The newest list of this account this device checked, as it
     * arrived: the `deviceList` an approver puts in the code handover and
     * a device that holds the identity key puts in the account record.
     */
    readonly ownDeviceList: Uint8Array | undefined;
}

/**
 * A desktop app's one-time key for a passkey hand-off. Kept in memory for
 * one sign-in or unlock; never saved.
 */
export class E2eeHandoffKey {
    free(): void;
    [Symbol.dispose](): void;
    constructor();
    /**
     * Opens a hand-off that must carry `secret`, the hand-off secret the
     * server gave this app for it, and be of `credentialId`, the passkey
     * the person chose to turn on. Frees the key. The result may seal a
     * wrap (`E2eeDevice.sealPasskeyWrapFromHandoff`); the passkey's output
     * stays inside it.
     */
    openWithSecret(sealed: Uint8Array | number[], secret: Uint8Array | number[], credential_id: Uint8Array | number[]): E2eeAuthenticatedUnlock;
    /**
     * Opens what the page sealed. Frees the key: an app opens one
     * hand-off per key pair. The passkey's output stays inside the result,
     * which only `E2eeDevice.createFromHandoff` and `unlockWithHandoff`
     * take: this result may open a wrap, never seal one. To turn a passkey
     * on, use `openWithSecret`.
     */
    open(sealed: Uint8Array | number[]): E2eePasskeyUnlock;
    readonly publicKey: Uint8Array;
}

/**
 * A passkey prompt's result that a page handed to this app.
 */
export class E2eePasskeyUnlock {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    /**
     * The passkey's credential ID, to pick its wrap.
     */
    readonly credentialId: Uint8Array;
}

/**
 * `m` or `a`: the class of a tag value, read without decrypting.
 */
export function envelopeClass(tag_value: string): string;

/**
 * A new random message id, for payloads the page builds itself.
 */
export function newMessageId(): string;

/**
 * Reads a passkey wrap without opening it: `{ account, identityKey,
 * credentialId }`.
 */
export function parsePasskeyWrap(wrap: Uint8Array | number[]): any;

/**
 * The PRF extension's `first` input for the passkey unlock, as text; the
 * page passes its UTF-8 bytes.
 */
export function passkeyPrfInput(): string;

/**
 * The fixed `PRIVMSG` body sent with every envelope.
 */
export function placeholderBody(): string;

/**
 * Seals a passkey's credential ID and PRF output to a desktop app's
 * one-time public key (`docs/wire.md` 12.5).
 */
export function sealHandoff(public_key: Uint8Array | number[], credential_id: Uint8Array | number[], prf: Uint8Array | number[]): Uint8Array;

/**
 * Seals a passkey's credential ID and PRF output with the 32-byte hand-off
 * secret this page fetched for the hand-off over the person's session, so
 * that the app may turn the passkey on (`docs/wire.md` 12.5.1).
 */
export function sealHandoffWithSecret(public_key: Uint8Array | number[], credential_id: Uint8Array | number[], prf: Uint8Array | number[], secret: Uint8Array | number[]): Uint8Array;

/**
 * The message tag's name, `+ircord/e2ee`.
 */
export function tagName(): string;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_e2eeauthenticatedunlock_free: (a: number, b: number) => void;
    readonly __wbg_e2eedevice_free: (a: number, b: number) => void;
    readonly __wbg_e2eehandoffkey_free: (a: number, b: number) => void;
    readonly __wbg_e2eepasskeyunlock_free: (a: number, b: number) => void;
    readonly e2eeauthenticatedunlock_credentialId: (a: number) => [number, number];
    readonly e2eedevice_acceptIdentityChange: (a: number, b: number, c: number, d: number, e: number) => [number, number, number];
    readonly e2eedevice_account: (a: number) => [number, number];
    readonly e2eedevice_addDevices: (a: number, b: number, c: number, d: any, e: number) => [number, number, number];
    readonly e2eedevice_admins: (a: number, b: number, c: number) => [number, number, number];
    readonly e2eedevice_admit: (a: number, b: number, c: number, d: any, e: number) => [number, number, number];
    readonly e2eedevice_anchorDeviceList: (a: number, b: number, c: number) => [number, number];
    readonly e2eedevice_applyCandidates: (a: number, b: number, c: number, d: any) => [number, number, number];
    readonly e2eedevice_certificate: (a: number) => [number, number];
    readonly e2eedevice_certificateRequest: (a: number) => [number, number, number, number];
    readonly e2eedevice_certifyDevice: (a: number, b: number, c: number, d: number) => [number, number, number, number];
    readonly e2eedevice_confirmCommit: (a: number, b: number, c: number) => [number, number];
    readonly e2eedevice_conversations: (a: number) => [number, number, number];
    readonly e2eedevice_createAccount: (a: any, b: number, c: number) => [number, number, number];
    readonly e2eedevice_createDevice: (a: any, b: number, c: number) => [number, number, number];
    readonly e2eedevice_createFromHandoff: (a: any, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => [number, number, number];
    readonly e2eedevice_createFromPasskey: (a: any, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number) => [number, number, number];
    readonly e2eedevice_createGroup: (a: number, b: number, c: number, d: any, e: any, f: number) => [number, number, number];
    readonly e2eedevice_deviceId: (a: number) => [number, number];
    readonly e2eedevice_deviceKey: (a: number) => [number, number];
    readonly e2eedevice_discardCommit: (a: number, b: number, c: number) => [number, number];
    readonly e2eedevice_encrypt: (a: number, b: number, c: number, d: number, e: number) => [number, number, number];
    readonly e2eedevice_encryptText: (a: number, b: number, c: number, d: number, e: number) => [number, number, number];
    readonly e2eedevice_epoch: (a: number, b: number, c: number) => [number, number, number];
    readonly e2eedevice_epochAuthenticator: (a: number, b: number, c: number) => [number, number, number, number];
    readonly e2eedevice_exportState: (a: number) => [number, number];
    readonly e2eedevice_forgetGroup: (a: number, b: number, c: number) => [number, number];
    readonly e2eedevice_groupSettings: (a: number, b: number, c: number) => [number, number, number];
    readonly e2eedevice_groups: (a: number) => any;
    readonly e2eedevice_handOver: (a: number, b: number, c: number, d: number, e: number) => [number, number, number];
    readonly e2eedevice_holdsIdentity: (a: number) => number;
    readonly e2eedevice_identityKey: (a: number) => [number, number];
    readonly e2eedevice_installCertificate: (a: number, b: number, c: number) => [number, number];
    readonly e2eedevice_installIdentity: (a: number, b: number, c: number) => [number, number];
    readonly e2eedevice_isActive: (a: number, b: number, c: number) => [number, number, number];
    readonly e2eedevice_isGroup: (a: number, b: number, c: number) => [number, number, number];
    readonly e2eedevice_joinDm: (a: number, b: number, c: number) => [number, number, number];
    readonly e2eedevice_joinGroup: (a: number, b: number, c: number) => [number, number, number];
    readonly e2eedevice_keyPackages: (a: number, b: number) => [number, number, number];
    readonly e2eedevice_lastResortKeyPackage: (a: number) => [number, number, number, number];
    readonly e2eedevice_letBackIn: (a: number, b: number, c: number, d: number, e: number, f: any, g: number) => [number, number, number];
    readonly e2eedevice_members: (a: number, b: number, c: number) => [number, number, number];
    readonly e2eedevice_nextDeviceList: (a: number, b: any, c: number) => [number, number, number];
    readonly e2eedevice_open: (a: any) => [number, number, number];
    readonly e2eedevice_openAccountRecord: (a: number, b: number, c: number) => [number, number, number];
    readonly e2eedevice_ownDeviceList: (a: number) => [number, number];
    readonly e2eedevice_pin: (a: number, b: number, c: number) => any;
    readonly e2eedevice_pinIdentity: (a: number, b: number, c: number, d: number, e: number) => [number, number, number, number];
    readonly e2eedevice_processCommit: (a: number, b: number, c: number) => [number, number, number];
    readonly e2eedevice_readmit: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => [number, number, number];
    readonly e2eedevice_receive: (a: number, b: number, c: number, d: number, e: number) => [number, number, number];
    readonly e2eedevice_rejoinRequest: (a: number, b: number, c: number) => [number, number, number, number];
    readonly e2eedevice_removeAccounts: (a: number, b: number, c: number, d: any) => [number, number, number];
    readonly e2eedevice_removeUnlisted: (a: number, b: number, c: number, d: number, e: number) => [number, number, number];
    readonly e2eedevice_sealAccountRecord: (a: number, b: number, c: number) => [number, number, number, number];
    readonly e2eedevice_sealIdentityFor: (a: number, b: number, c: number) => [number, number, number, number];
    readonly e2eedevice_sealPasskeyWrap: (a: number, b: number, c: number, d: number, e: number) => [number, number, number, number];
    readonly e2eedevice_sealPasskeyWrapFromHandoff: (a: number, b: number) => [number, number, number, number];
    readonly e2eedevice_securityCode: (a: number, b: number, c: number) => [number, number, number];
    readonly e2eedevice_selfUpdate: (a: number, b: number, c: number) => [number, number, number];
    readonly e2eedevice_setAdmin: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number, number];
    readonly e2eedevice_setGroupTitle: (a: number, b: number, c: number, d: number, e: number) => [number, number, number];
    readonly e2eedevice_setTagBudget: (a: number, b: number) => [number, number];
    readonly e2eedevice_setVerified: (a: number, b: number, c: number, d: number) => [number, number];
    readonly e2eedevice_signOut: (a: number, b: number, c: number) => [number, number];
    readonly e2eedevice_startDm: (a: number, b: number, c: number, d: any, e: any, f: number) => [number, number, number];
    readonly e2eedevice_unlockWithHandoff: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number];
    readonly e2eedevice_unlockWithPasskey: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => [number, number];
    readonly e2eehandoffkey_new: () => [number, number, number];
    readonly e2eehandoffkey_open: (a: number, b: number, c: number) => [number, number, number];
    readonly e2eehandoffkey_openWithSecret: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => [number, number, number];
    readonly e2eehandoffkey_publicKey: (a: number) => [number, number];
    readonly e2eepasskeyunlock_credentialId: (a: number) => [number, number];
    readonly envelopeClass: (a: number, b: number) => [number, number, number, number];
    readonly newMessageId: () => [number, number, number, number];
    readonly parsePasskeyWrap: (a: number, b: number) => [number, number, number];
    readonly passkeyPrfInput: () => [number, number];
    readonly placeholderBody: () => [number, number];
    readonly sealHandoff: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number, number, number];
    readonly sealHandoffWithSecret: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => [number, number, number, number];
    readonly tagName: () => [number, number];
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __wbindgen_exn_store: (a: number) => void;
    readonly __externref_table_alloc: () => number;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __externref_table_dealloc: (a: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
