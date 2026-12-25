import { z } from "zod";
import {
  elementTransformSchema,
  motionSchema,
  type ReplayEdits,
  type Target,
} from "./model.js";

export const elementPatchSchema = z
  .object({
    text: z.string().max(30000).nullable().optional(),
    hidden: z.boolean().optional(),
    style: z
      .record(z.string().min(1).max(100), z.string().max(4000).nullable())
      .optional(),
    transform: z
      .object({
        x: elementTransformSchema.shape.x.removeDefault().optional(),
        y: elementTransformSchema.shape.y.removeDefault().optional(),
        scaleX: elementTransformSchema.shape.scaleX.removeDefault().optional(),
        scaleY: elementTransformSchema.shape.scaleY.removeDefault().optional(),
      })
      .strict()
      .nullable()
      .optional(),
    /** Each given field replaces that field; null takes it, or all, away. */
    motion: z
      .object({
        speed: motionSchema.shape.speed.nullable(),
        time: motionSchema.shape.time.nullable(),
        amount: motionSchema.shape.amount.nullable(),
        keys: motionSchema.shape.keys.nullable(),
        fps: motionSchema.shape.fps.nullable(),
      })
      .strict()
      .nullable()
      .optional(),
    reset: z.boolean().optional(),
  })
  .strict();
export type ElementPatch = z.infer<typeof elementPatchSchema>;
export {
  effectiveElementEdit,
  elementKey,
  hexColor,
  layerName,
  patchElement,
  type ElementEdit,
} from "./element-edit-core.js";
