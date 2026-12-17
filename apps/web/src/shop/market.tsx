'use client';

import { useEffect, useRef } from 'react';
import type { CatalogVariety } from '../lib/catalog';
import type { profile } from './profile';
import { mount } from './store.mjs';
import './market.css';

type Props = { profile: ReturnType<typeof profile>; products: CatalogVariety[]; desk?: boolean };
export default function Market(props: Props) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (root.current) return mount(root.current, props);
  }, [props]);
  return <main><div ref={root} /><noscript>Enable JavaScript to use the basket. {props.profile.email}</noscript></main>;
}
