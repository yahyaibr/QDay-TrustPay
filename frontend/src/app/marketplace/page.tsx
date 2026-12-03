"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { Heading, Pager, ProductImage, QueryState } from "@/components/commerce-ui";
import { api, money, short, validateProductPage, type Product } from "@/lib/commerce";

export default function Marketplace() {
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("");
  const [sort, setSort] = useState("name");
  const params = new URLSearchParams({ page: String(page), q, category, sort });
  const catalog = useQuery({
    queryKey: ["catalog", page, q, category, sort],
    queryFn: ({ signal }) => api<{ items: Product[]; categories: string[]; more: boolean }>(`/commerce/products?${params}`, undefined, { signal }).then(validateProductPage),
    placeholderData: (previous) => previous, retry: false,
  });
  return <div className="stack">
    <div className="row spread"><Heading title="Marketplace" description="Browse seller listings and pay with tUSD8 held in escrow." /><Link className="button" href="/seller">Manage listings</Link></div>
    <div className="panel filters">
      <label className="field grow">Search products<input value={q} maxLength={100} placeholder="Search by name or description" onChange={(event) => { setQ(event.target.value); setPage(1); }} /></label>
      <label className="field">Category<select value={category} onChange={(event) => { setCategory(event.target.value); setPage(1); }}><option value="">All categories</option>{catalog.data?.categories.map((value) => <option key={value}>{value}</option>)}</select></label>
      <label className="field">Sort by<select value={sort} onChange={(event) => { setSort(event.target.value); setPage(1); }}><option value="name">Name</option><option value="price">Price, low to high</option><option value="price-desc">Price, high to low</option></select></label>
    </div>
    <QueryState pending={catalog.isPending} error={catalog.error} retry={catalog.refetch} />
    {catalog.data && <>
      {!catalog.data.items.length && <p className="panel muted">No active listings match your search.</p>}
      <div className="grid-cards">{catalog.data.items.map((product) => <article key={product.id} className="panel stack">
        <ProductImage key={product.image_url} source={product.image_url} name={product.name} />
        <div><p className="eyebrow">{product.category}</p><h2 className="wrap">{product.name}</h2><p className="muted">Seller {short(product.seller)}</p></div>
        <div><p>{money(product.price_raw)}</p><p className="muted">Seller collateral {money(product.guarantee_raw)}</p></div>
        <Link className="button" href={`/marketplace/${product.id}`}>View product</Link>
      </article>)}</div>
      <Pager page={page} more={catalog.data.more && !catalog.isPlaceholderData} change={setPage} />
    </>}
  </div>;
}
