import asyncio

from app.core.database import engine, Base
from app.models import entities


async def main():
    try:
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)

        print("DATABASE INITIALIZED SUCCESSFULLY")

        for table in Base.metadata.sorted_tables:
            print("TABLE:", table.name)
    finally:
        await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
