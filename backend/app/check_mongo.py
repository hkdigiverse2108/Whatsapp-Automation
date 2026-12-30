"""Read-only connectivity and change-stream check for the configured MongoDB."""

from app.database import mongo
from pymongo.errors import PyMongoError


def run():
    db = mongo()
    try:
        db.command("ping")
        hello = db.command("hello")
        if not (hello.get("setName") or hello.get("msg") == "isdbgrid"):
            raise SystemExit(
                "MongoDB connected. Use Atlas or a replica set for transactions."
            )
        with db.watch(
            [{"$match": {"ns.coll": "hk_live_contacts"}}], max_await_time_ms=1000
        ):
            print(
                "MongoDB connected. Replica-set or sharded topology detected. Change stream opened."
            )
    finally:
        db.client.close()


if __name__ == "__main__":
    try:
        run()
    except PyMongoError as exc:
        raise SystemExit(
            f"MongoDB check failed ({type(exc).__name__}). Check URI, database, network and change-stream privileges."
        ) from None
