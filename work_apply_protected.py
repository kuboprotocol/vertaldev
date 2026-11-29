import sys
def edit(p, ops):
    s=open(p).read()
    for kind, anchor, new in ops:
        assert s.count(anchor)==1, (p, anchor[:60], s.count(anchor))
        s = s.replace(anchor, anchor+new if kind=='after' else new+anchor, 1)
    open(p,'w').write(s)
edit('supabase/functions/_shared/chatAgent.ts', [
 ('after','import { EMAIL_RULES, type EmailRoute } from "./emailRouting.ts";\n','import { CHAT_FILES_RULES, CHAT_FILES_TOOL_PROMPT, parseChatFilesAction, type ChatFilesAction } from "./chatFiles/prompt.ts"; // CHAT_FILES: arquivos do usuário (flag VERTAL_CHAT_FILES_*)\n'),
 ('after','  | { tool: "image"; prompt: string }\n','  | ChatFilesAction // CHAT_FILES: list/search/read nos arquivos guardados (flag VERTAL_CHAT_FILES_*)\n'),
 ('after','  image: "1 crédito",\n','  files: "grátis", // CHAT_FILES\n'),
 ('before','  /** AUTO_CONTINUE (VERTAL_CHAT_AUTOCONTINUE_*','  chatFiles?: boolean; // CHAT_FILES: ferramenta files + regras, só com a flag ligada para a conta E a conversa falando de arquivos. Ausente = prompt igual ao de antes.\n'),
 ('after','    ctx.voiceClone ? voiceCloneToolPrompt(ctx.voiceClone) : "",\n','    ctx.chatFiles ? CHAT_FILES_TOOL_PROMPT : "", // CHAT_FILES\n'),
 ('after','    ctx.voiceClone ? `${VOICE_CLONE_RULES}\\n` : "",\n','    ctx.chatFiles ? `${CHAT_FILES_RULES}\\n` : "", // CHAT_FILES\n'),
 ('before','    case "voice_clone":\n      return parseVoiceCloneAction(a);','    case "files": return parseChatFilesAction(a); // CHAT_FILES\n'),
])
edit('supabase/functions/creative-router/index.ts', [
 ('after','import { DONA_MARIA_PAYMENT_PROVIDERS, DONA_MARIA_PERSONA, DONA_MARIA_PUBLISH_TARGETS, donaMariaPixAllowed, donaMariaPixBlock } from "../_shared/donaMariaPix.ts";\n','import { chatFilesAllowedFor, handleChatFilesRequest } from "../_shared/chatFiles/server.ts"; // CHAT_FILES: arquivos do Vertal Chat (flag VERTAL_CHAT_FILES_*)\nimport { wantsChatFiles } from "../_shared/chatFiles/prompt.ts"; // CHAT_FILES\n'),
 ('after','    if (body?.tool === "agent_op") return jsonResponse(...(await handleChatBrainOp(user, body?.op_input ?? {})));\n','    if (body?.tool === "chat_files") return jsonResponse(...(await handleChatFilesRequest(user, body?.files ?? {}))); // CHAT_FILES: grátis, limite por usuário; fora da allowlist responde 404\n'),
 ('after','  const voiceCloneOn = voiceCloneOk && wantsVoiceClone([...all.slice(-6), ...results.slice(-4).map((r) => JSON.stringify(r))]);\n','  const chatFilesOk = !delegated && chatFilesAllowedFor(user.id); // CHAT_FILES (fora da allowlist nada muda)\n  const chatFilesOn = chatFilesOk && wantsChatFiles([...all.slice(-8), ...results.slice(-6)]); // CHAT_FILES\n'),
 ('after','    ...(voiceCloneOn ? { voiceClone: voiceCloneCosts(voiceEnv) } : {}),\n','    ...(chatFilesOn ? { chatFiles: true } : {}), // CHAT_FILES\n'),
 ('after','    if (!voiceCloneOk) actions = actions.filter((a) => a.tool !== "voice_clone");\n','    if (!chatFilesOk) actions = actions.filter((a) => a.tool !== "files"); // CHAT_FILES\n'),
])
edit('src/lib/chatAgent/runAction.ts', [
 ('after',"import { eventsForTask, formatCents } from '@/lib/navigator/navigatorCore';\n","import { chatFilesActionLabel, runChatFilesAction } from '@/lib/chatFiles/agentTool'; // CHAT_FILES: ferramenta files (list/search/read)\n"),
 ('after',"      case 'memory':\n        return await runMemory(action);\n","      case 'files': return await runChatFilesAction(action, { conversationId: ctx.chatConversationId }); // CHAT_FILES\n"),
 ('after',"    case 'memory': return action.op === 'forget' ? 'Esquecendo da memória' : 'Consultando a memória';\n","    case 'files': return chatFilesActionLabel(action); // CHAT_FILES\n"),
])
p='src/lib/chatFiles/extract.ts'
s=open(p).read()
old="    const h = entry.internalStream('uint8array');"
assert old in s
s=s.replace(old,"    // internalStream existe no JSZip 3 (StreamHelper), mas não está nos tipos publicados.\n    const h = (entry as unknown as { internalStream(t: 'uint8array'): ZipStream }).internalStream('uint8array');")
s=s.replace("interface ZipObjInternal {","interface ZipStream {\n  on(ev: 'data', cb: (chunk: Uint8Array) => void): ZipStream;\n  on(ev: 'error', cb: (e: Error) => void): ZipStream;\n  on(ev: 'end', cb: () => void): ZipStream;\n  pause(): ZipStream;\n  resume(): ZipStream;\n}\n\ninterface ZipObjInternal {",1)
open(p,'w').write(s)
print("ok")
