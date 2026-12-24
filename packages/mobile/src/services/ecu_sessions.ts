import type { IDeviceConnector } from '@/core/interfaces/device_connector';
import { ENGINE_ECU_ADDRESS } from '@/core/constants/ecu_names';
import type { VgateStack } from '@/infrastructure/ble/vgate_stack';
import { UDSHandler, type TransportRunner } from '@/infrastructure/uds_handler';
import { MapDidCodec, defaultDidMap } from '@/infrastructure/did_codec';

/**
 * SPEC 0057 — one UDS session per physical ECU. The engine (7E0) keeps the stack's
 * own handler (its keep-alive is wired in `establishSession`); every other ECU gets a
 * UDSHandler over a connector view addressed to it, created on first use and cached
 * per stack (a reconnection builds a new stack, so it starts clean).
 *
 * The handlers do NOT take the transport mutex: callers run each handler call inside
 * one `enqueueTransportOp`/`withTransport` operation. Only the keep-alive tick uses the
 * runner given here (the mutex, `alert` priority), like the engine's.
 */
const handlersByStack = new WeakMap<VgateStack, Map<string, UDSHandler>>();

/** Connector view that sends everything to one ECU; lifecycle stays with the shared connector. */
export function targetedConnector(stack: VgateStack, ecuAddress: string): IDeviceConnector {
  const base = stack.connector;
  return {
    connect: () => Promise.reject(new Error('targetedConnector: connect through the shared connector')),
    disconnect: () => Promise.resolve(),
    isConnected: () => base.isConnected(),
    send: (data: Buffer) => (ecuAddress === ENGINE_ECU_ADDRESS ? base.send(data) : base.send(data, ecuAddress)),
    msSinceRead: () => base.msSinceRead(ecuAddress === ENGINE_ECU_ADDRESS ? undefined : ecuAddress)
  };
}

export function handlerFor(stack: VgateStack, ecuAddress: string, keepAliveRunner: TransportRunner): UDSHandler {
  if (ecuAddress === ENGINE_ECU_ADDRESS) return stack.handler;
  let byEcu = handlersByStack.get(stack);
  if (!byEcu) {
    byEcu = new Map();
    handlersByStack.set(stack, byEcu);
  }
  let handler = byEcu.get(ecuAddress);
  if (!handler) {
    handler = new UDSHandler(targetedConnector(stack, ecuAddress), new MapDidCodec(defaultDidMap()));
    handler.setKeepAliveRunner(keepAliveRunner);
    byEcu.set(ecuAddress, handler);
  }
  return handler;
}

/** Stops the keep-alive of every non-engine ECU session of `stack` (link lost / disconnect). */
export function disposeEcuSessions(stack: VgateStack): void {
  const byEcu = handlersByStack.get(stack);
  if (!byEcu) return;
  for (const handler of byEcu.values()) handler.dispose();
  handlersByStack.delete(stack);
}
