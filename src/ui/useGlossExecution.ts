import { useCallback, useEffect, useRef, useState } from 'react';
import { runLocalAIStream, type StreamHandle } from '../core/client';
import type {
  CapabilityId,
  DictionaryEntry,
  ExecutionRequest,
  PortServerEvent,
  ResolvedDirection,
  StreamEngineTag,
} from '../core/types';

export interface GlossExecutionState {
  status: 'idle' | 'loading' | 'streaming' | 'done' | 'error';
  requestId: string | null;
  resolvedCapability: CapabilityId | null;
  resolvedDirection: ResolvedDirection | null;
  text: string;
  dictionary: Partial<DictionaryEntry> | null;
  engine: StreamEngineTag | null;
  engineLabel: string | null;
  elapsedMs: number | null;
  fromCache: boolean;
  error: {
    code: string;
    message: string;
    hint?: string;
  } | null;
}

const INITIAL_STATE: GlossExecutionState = {
  status: 'idle',
  requestId: null,
  resolvedCapability: null,
  resolvedDirection: null,
  text: '',
  dictionary: null,
  engine: null,
  engineLabel: null,
  elapsedMs: null,
  fromCache: false,
  error: null,
};

export function useGlossExecution() {
  const [state, setState] = useState<GlossExecutionState>(INITIAL_STATE);
  const activeHandleRef = useRef<StreamHandle | null>(null);
  const activeRequestIdRef = useRef<string | null>(null);

  const cancel = useCallback(() => {
    activeHandleRef.current?.cancel();
    activeHandleRef.current = null;
  }, []);

  const reset = useCallback(() => {
    cancel();
    activeRequestIdRef.current = null;
    setState(INITIAL_STATE);
  }, [cancel]);

  const execute = useCallback((params: Omit<ExecutionRequest, 'requestId'>) => {
    activeHandleRef.current?.cancel();

    const requestId = `req-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    activeRequestIdRef.current = requestId;

    setState({
      status: 'loading',
      requestId,
      resolvedCapability: params.capability === 'auto' ? null : params.capability,
      resolvedDirection: null,
      text: '',
      dictionary: null,
      engine: null,
      engineLabel: null,
      elapsedMs: null,
      fromCache: false,
      error: null,
    });

    const handle = runLocalAIStream(
      { ...params, requestId },
      (event: PortServerEvent) => {
        if (activeRequestIdRef.current !== event.requestId) return;

        if (event.type === 'started') {
          setState((prev) => ({
            ...prev,
            status: 'streaming',
            resolvedCapability: event.resolvedCapability,
            resolvedDirection: event.resolvedDirection ?? prev.resolvedDirection,
            engine: event.engine,
            engineLabel: event.engineLabel ?? prev.engineLabel,
            fromCache: Boolean(event.fromCache),
          }));
          return;
        }

        if (event.type === 'chunk') {
          setState((prev) => ({
            ...prev,
            status: 'streaming',
            resolvedCapability: event.resolvedCapability,
            text: event.text,
            dictionary: event.dictionary ?? prev.dictionary,
          }));
          return;
        }

        if (event.type === 'done') {
          activeHandleRef.current = null;
          setState((prev) => ({
            ...prev,
            status: 'done',
            resolvedCapability: event.resolvedCapability,
            resolvedDirection: event.resolvedDirection ?? prev.resolvedDirection,
            text: event.text,
            dictionary: event.dictionary ?? prev.dictionary,
            engine: event.engine,
            engineLabel: event.engineLabel ?? prev.engineLabel,
            elapsedMs: event.elapsedMs,
            fromCache: Boolean(event.fromCache),
            error: null,
          }));
          return;
        }

        if (event.type === 'error') {
          activeHandleRef.current = null;
          setState((prev) => ({
            ...prev,
            status: 'error',
            error: {
              code: event.code,
              message: event.message,
              hint: event.hint,
            },
          }));
        }
      },
    );

    activeHandleRef.current = handle;
  }, []);

  useEffect(() => {
    return () => {
      activeHandleRef.current?.cancel();
    };
  }, []);

  return { state, execute, cancel, reset };
}
