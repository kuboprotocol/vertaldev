export declare const PAIR_ALPHABET: string
export declare function sha256Hex(text: string): string
export declare function normalizePairCode(input: unknown): string
export declare function pairChannel(code: string): string
export declare function roomChannel(secret: string): string
export declare function confirmDigits(code: string, nonce: string): string
export declare function viewerProof(secret: string, viewerId: string, nonce: string): string
export declare function newNonce(): string
export declare function checkViewerProof(secret: string, viewerId: string, nonce: string, proof: unknown): boolean
export declare function isRoomSecret(s: unknown): s is string
