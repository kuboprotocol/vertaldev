// Image Editor (hub /agents) — gera a imagem com a GPU própria (FLUX) primeiro e Nano Banana via OpenRouter
// como reserva (o mesmo caminho do Vertal Imagem). Antes usava só o gateway da Lovable, que não tem chave em
// produção: todo pedido falhava. A imagem vai para o bucket público `public-assets` e o job guarda o link.
import { runAgent } from "../_shared/agentRuntime.ts";
import { generateCreativeImage, hostCreativeImage, shapeFromSize } from "../_shared/creativeImageGen.ts";
import { z } from "npm:zod@3";

const InputSchema = z.object({
  prompt: z.string().min(1).max(5000),
  size: z.enum(["1024x1024", "1024x1792", "1792x1024"]).optional().default("1024x1024"),
  style: z.string().max(100).optional(),
});

Deno.serve((req) =>
  runAgent("image-editor", req, async ({ input, userId, jobId, admin }) => {
    const startedAt = Date.now();
    const parsed = InputSchema.safeParse(input);
    if (!parsed.success) {
      throw new Error(`invalid_input: ${JSON.stringify(parsed.error.flatten().fieldErrors)}`);
    }
    const { prompt, size, style } = parsed.data;
    const finalPrompt = style ? `${prompt}. Estilo: ${style}.` : prompt;

    const { image, fails } = await generateCreativeImage(finalPrompt, Deno.env.toObject(), {
      shape: shapeFromSize(size),
      startedAt,
    });
    if (!image) {
      console.warn("[agent-image-editor] no image:", fails.join(", "));
      throw new Error("image_generation_failed");
    }

    const hosted = await hostCreativeImage(admin.storage.from("public-assets"), image.url, {
      userId,
      folder: "agents",
      id: jobId,
    });
    // Sem hospedar não devolve data URL de megabytes para o job: falha e o runtime reembolsa.
    if (!hosted && image.url.startsWith("data:")) throw new Error("image_store_failed");

    return {
      output: {
        prompt: finalPrompt,
        size,
        image_url: hosted ?? image.url,
        engine: image.provider === "own" ? "vertal" : image.provider,
        ms: image.ms,
      },
    };
  })
);
