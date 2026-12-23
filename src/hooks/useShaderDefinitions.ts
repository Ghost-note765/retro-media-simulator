import { useSyncExternalStore } from 'react';
import {
  getAllShaderDefinitions,
  getCustomShaderPlugins,
  subscribeShaderRegistry,
} from '../engine/ShaderRegistry';
import type { CustomShaderPlugin, ShaderDefinition } from '../types/pipeline';

export function useShaderDefinitions(): ShaderDefinition[] {
  return useSyncExternalStore(
    subscribeShaderRegistry,
    getAllShaderDefinitions,
    getAllShaderDefinitions
  );
}

let cachedCustomPlugins: CustomShaderPlugin[] = getCustomShaderPlugins();
subscribeShaderRegistry(() => {
  cachedCustomPlugins = getCustomShaderPlugins();
});

export function useCustomShaderPlugins(): CustomShaderPlugin[] {
  return useSyncExternalStore(
    subscribeShaderRegistry,
    () => cachedCustomPlugins,
    () => cachedCustomPlugins
  );
}
