"use client";

import { useSyncExternalStore } from "react";
import { readDemoToken } from "@/lib/demo";

const subscribe = () => () => {};

/** True for a demo visitor. */
export const useIsDemo = () => useSyncExternalStore(subscribe, () => readDemoToken() !== null, () => false);
