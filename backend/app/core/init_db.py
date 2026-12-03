"""Initialize the baseline schema and apply additive PostgreSQL migrations."""
import asyncio

from sqlalchemy import Column, MetaData, String, Table, select, text

from app.core.database import Base, engine
from app.models import entities
from app.models.commerce import Checkout, IndexCursor, OrderEvent, Product, WorkspaceEvidence

MIGRATIONS = {
    "0001_commerce_v2": tuple(
        model.__table__ for model in (Product, Checkout, IndexCursor, OrderEvent, WorkspaceEvidence)
    ),
}
history = Table("trustpay_schema_migrations", MetaData(), Column("revision", String(80), primary_key=True))


async def main():
    try:
        async with engine.begin() as conn:
            await conn.execute(text("SELECT pg_advisory_xact_lock(440050001)"))
            new_tables = {table for tables in MIGRATIONS.values() for table in tables}
            baseline = [table for table in Base.metadata.sorted_tables if table not in new_tables]
            await conn.run_sync(lambda sync: Base.metadata.create_all(sync, tables=baseline))
            await conn.run_sync(history.metadata.create_all)
            applied = set((await conn.scalars(select(history.c.revision))).all())
            for revision, tables in MIGRATIONS.items():
                if revision in applied:
                    continue
                await conn.run_sync(lambda sync: Base.metadata.create_all(sync, tables=tables))
                await conn.execute(history.insert().values(revision=revision))
                print(f"Applied {revision}")
        print("Database schema is current.")
    finally:
        await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
