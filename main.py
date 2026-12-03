import os, sqlite3, json, secrets, time, threading
from urllib.request import Request, build_opener, ProxyHandler
import logging
from urllib.error import HTTPError, URLError
from uuid import UUID
from contextlib import closing
from pathlib import Path
from fastapi import FastAPI, Depends, HTTPException
from fastapi.security import HTTPBasic, HTTPBasicCredentials
from fastapi.responses import FileResponse, JSONResponse
from fastapi.exceptions import RequestValidationError
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, model_validator

app = FastAPI(title="Rating Chips")
@app.exception_handler(RequestValidationError)
async def validation_error(request, exc):
    return JSONResponse(status_code=422, content={"detail":"Проверьте введённые данные: заполните обязательные поля, соблюдайте допустимые значения и вводите целые числа."})
security = HTTPBasic(auto_error=False)
password = os.environ.get("ADMIN_PASSWORD", "")
db_path = os.environ.get("DB_PATH", "rating.db")
base = Path(__file__).parent
def auth(c: HTTPBasicCredentials | None = Depends(security)):
    if c is None or not password or not secrets.compare_digest(c.username.encode(), b"admin") or not secrets.compare_digest(c.password.encode(), password.encode()):
        raise HTTPException(401, "Неверный логин или пароль", headers={"WWW-Authenticate":"Basic"})
def db():
    conn = sqlite3.connect(db_path, timeout=10)
    conn.row_factory = sqlite3.Row
    return conn

class Tier(BaseModel):
    name: str = Field(min_length=1,max_length=40)
    bb: int = Field(ge=2,le=1000000)
    min_bb: int = Field(ge=1,le=1000)
    max_bb: int = Field(ge=1,le=1000)
    cap: int = Field(ge=0,le=1000000000)
    @model_validator(mode="after")
    def check(self):
        if self.max_bb < self.min_bb: raise ValueError("Максимальный бай-ин не может быть меньше минимального")
        return self
class Rules(BaseModel):
    silver: int = Field(gt=0,le=1000000000)
    gold: int = Field(gt=0,le=1000000000)
    percent: int = Field(ge=1,le=100)
    max_percent: int = Field(default=30,ge=1,le=100)
    lower: bool
    tiers: list[Tier] = Field(min_length=3,max_length=3)
    @model_validator(mode="after")
    def check(self):
        if self.percent > self.max_percent: raise ValueError("Процент рейтинга не может превышать верхнюю границу")
        if self.gold <= self.silver: raise ValueError("Порог Gold должен быть выше порога Silver")
        return self
default = Rules(silver=75000,gold=150000,percent=15,lower=True,tiers=[
    Tier(name=n,bb=b,min_bb=50,max_bb=100,cap=c) for n,b,c in [("Bronze",50,10000),("Silver",100,20000),("Gold",200,40000)]])
with closing(db()) as c, c:
    c.execute("CREATE TABLE IF NOT EXISTS rules (id INTEGER PRIMARY KEY, data TEXT NOT NULL)")
    c.execute("INSERT OR IGNORE INTO rules VALUES (1,?)",(default.model_dump_json(),))
    c.execute("CREATE TABLE IF NOT EXISTS players (id INTEGER PRIMARY KEY, name TEXT NOT NULL COLLATE NOCASE UNIQUE, rating INTEGER NOT NULL, seat_table INTEGER NOT NULL, spent INTEGER NOT NULL DEFAULT 0, final_stack INTEGER)")
    c.execute("CREATE TABLE IF NOT EXISTS transfers (id INTEGER PRIMARY KEY, player_id INTEGER NOT NULL, source INTEGER NOT NULL, target INTEGER NOT NULL, stack INTEGER NOT NULL, spent_at_move INTEGER NOT NULL)")
    if "withdrawn" not in {r["name"] for r in c.execute("PRAGMA table_info(transfers)")}:
        c.execute("ALTER TABLE transfers ADD COLUMN withdrawn INTEGER NOT NULL DEFAULT 0")
    c.execute("CREATE TABLE IF NOT EXISTS evenings (id INTEGER PRIMARY KEY, ended_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, data TEXT NOT NULL)")
    c.execute("CREATE TABLE IF NOT EXISTS operations (id INTEGER PRIMARY KEY, player_id INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, kind TEXT NOT NULL, data TEXT NOT NULL)")
    if "cashout_at_move" not in {r["name"] for r in c.execute("PRAGMA table_info(transfers)")}:
        c.execute("ALTER TABLE transfers ADD COLUMN cashout_at_move INTEGER NOT NULL DEFAULT 0")
    for col in ("previous_cashout","session_start_spent"):
        if col not in {r["name"] for r in c.execute("PRAGMA table_info(players)")}:
            c.execute("ALTER TABLE players ADD COLUMN "+col+" INTEGER NOT NULL DEFAULT 0")
    if "undone" not in {r["name"] for r in c.execute("PRAGMA table_info(operations)")}:
        c.execute("ALTER TABLE operations ADD COLUMN undone INTEGER NOT NULL DEFAULT 0")
def record(c,pid,kind,**data):
    c.execute("INSERT INTO operations(player_id,kind,data) VALUES(?,?,?)",(pid,kind,json.dumps(data,ensure_ascii=False)))
def operations(c,pid):
    return [{"id":r["id"],"undone":bool(r["undone"]),"kind":r["kind"],"created_at":r["created_at"],**json.loads(r["data"])} for r in c.execute("SELECT * FROM operations WHERE player_id=? ORDER BY id",(pid,))]
def table_totals(c,i):
    a=c.execute("SELECT COALESCE(SUM(spent),0),COALESCE(SUM(final_stack),0)+COALESCE(SUM(previous_cashout),0) FROM players WHERE seat_table=?",(i,)).fetchone()
    # Buy-ins follow the player row; compensate for historical moves.
    incoming=a[0]
    outgoing=a[1]
    for t in c.execute("SELECT * FROM transfers WHERE source=? OR target=?",(i,i)):
        if t["source"]==i:
            incoming+=t["spent_at_move"]
            outgoing+=t["stack"]+t["withdrawn"]+t["cashout_at_move"]
        if t["target"]==i:
            incoming+=t["stack"]-t["spent_at_move"]
            outgoing-=t["cashout_at_move"]
    return {"in":incoming,"out":outgoing,"balance":incoming-outgoing}
def rules(c): return Rules.model_validate_json(c.execute("SELECT data FROM rules WHERE id=1").fetchone()[0])
def category(r,s): return 2 if r>=s.gold else 1 if r>=s.silver else 0
def calc(r,i,s):
    t=s.tiers[i]
    lim=min(r*s.percent//100,t.cap)
    return {"category":category(r,s),"limit":lim,"min":t.bb*t.min_bb,"max":min(t.bb*t.max_bb,lim),"allowed":i==category(r,s) or (s.lower and i<category(r,s))}
class Player(BaseModel):
    name: str = Field(min_length=1,max_length=80)
    rating: int = Field(ge=0,le=1000000000)
    table: int = Field(ge=0,le=2)
class Amount(BaseModel):
    amount: int = Field(ge=0,le=1000000000)
@app.get("/",dependencies=[Depends(auth)])
def home(): return FileResponse(base/"static/index.html")
app.mount("/static",StaticFiles(directory=base/"static"),name="static")
@app.get("/api/state",dependencies=[Depends(auth)])
def state():
    with closing(db()) as c:
        return {"rules":rules(c),"players":[{**dict(p),"operations":operations(c,p["id"])} for p in c.execute("SELECT players.*, (SELECT stack FROM transfers WHERE player_id=players.id ORDER BY id DESC LIMIT 1) AS transferred_stack, (SELECT COALESCE(SUM(withdrawn),0) FROM transfers WHERE player_id=players.id) AS withdrawn FROM players ORDER BY id")],"tables":[table_totals(c,i) for i in range(3)]}
@app.put("/api/rules",dependencies=[Depends(auth)])
def update(s:Rules):
    with closing(db()) as c,c:
        c.execute("BEGIN IMMEDIATE")
        if c.execute("SELECT COUNT(*) FROM players").fetchone()[0]: raise HTTPException(409,"Перед изменением правил очистите рассадку")
        c.execute("UPDATE rules SET data=? WHERE id=1",(s.model_dump_json(),))
    return {"ok":True}
@app.post("/api/players",dependencies=[Depends(auth)])
def add(p:Player):
    with closing(db()) as c,c:
        c.execute("BEGIN IMMEDIATE")
        v=calc(p.rating,p.table,rules(c))
        if not p.name.strip() or not v["allowed"] or v["max"]<v["min"]: raise HTTPException(400,"Игрок не подходит для выбранного стола или его лимит меньше минимального бай-ина")
        if c.execute("SELECT COUNT(*) FROM players WHERE seat_table=? AND final_stack IS NULL",(p.table,)).fetchone()[0]>=10: raise HTTPException(409,"За столом нет свободных мест")
        try:
            cur=c.execute("INSERT INTO players(name,rating,seat_table) VALUES(?,?,?)",(p.name.strip(),p.rating,p.table))
            record(c,cur.lastrowid,"add",table=p.table,rating=p.rating)
        except sqlite3.IntegrityError: raise HTTPException(409,"Игрок с таким именем уже зарегистрирован")
    return {"ok":True}
class Transfer(BaseModel):
    table: int = Field(ge=0,le=2)
    stack: int = Field(default=0,ge=0,le=30000000000)
    source: int = Field(ge=0,le=2)
    actual_stack: int | None = Field(default=None,ge=0,le=30000000000)
@app.post("/api/players/{pid}/transfer",dependencies=[Depends(auth)])
def transfer(pid:int,a:Transfer):
    with closing(db()) as c,c:
        c.execute("BEGIN IMMEDIATE")
        p=c.execute("SELECT * FROM players WHERE id=?",(pid,)).fetchone()
        if not p: raise HTTPException(404,"Игрок не найден")
        if p["final_stack"] is not None: raise HTTPException(409,"Игрок уже завершил игру")
        if p["seat_table"]!=a.source: raise HTTPException(409,"Стол игрока изменился, обновите данные")
        if p["seat_table"]==a.table: raise HTTPException(400,"Игрок уже за этим столом")
        v=calc(p["rating"],a.table,rules(c))
        if not v["allowed"] or v["max"]<v["min"]: raise HTTPException(400,"Игрок не подходит для выбранного стола")
        if c.execute("SELECT COUNT(*) FROM players WHERE seat_table=? AND final_stack IS NULL",(a.table,)).fetchone()[0]>=10: raise HTTPException(409,"За столом нет свободных мест")
        balance=table_totals(c,a.source)["balance"]
        actual=a.stack if a.actual_stack is None else a.actual_stack
        if (p["spent"]==p["session_start_spent"] and actual) or a.stack>actual or actual>balance: raise HTTPException(400,"Недопустимый стек для пересадки")
        others=c.execute("SELECT COUNT(*) FROM players WHERE seat_table=? AND final_stack IS NULL AND id<>? AND spent>session_start_spent AND final_stack IS NULL",(a.source,pid)).fetchone()[0]
        if not others and actual!=balance: raise HTTPException(400,"Последний играющий участник должен указать весь остаток фишек стола")
        c.execute("INSERT INTO transfers(player_id,source,target,stack,spent_at_move,withdrawn,cashout_at_move) VALUES(?,?,?,?,?,?,?)",(pid,a.source,a.table,a.stack,p["spent"],actual-a.stack,p["previous_cashout"]))
        c.execute("UPDATE players SET seat_table=? WHERE id=?",(a.table,pid))
        record(c,pid,"transfer",source=a.source,target=a.table,stack=a.stack,withdrawn=actual-a.stack)
    return {"ok":True}
@app.post("/api/players/{pid}/buyin",dependencies=[Depends(auth)])
def buyin(pid:int,a:Amount):
    with closing(db()) as c,c:
        c.execute("BEGIN IMMEDIATE")
        p=c.execute("SELECT * FROM players WHERE id=?",(pid,)).fetchone()
        if not p: raise HTTPException(404, "Игрок не найден")
        v=calc(p["rating"],p["seat_table"],rules(c))
        if p["final_stack"] is not None or not v["min"]<=a.amount<=v["max"] or p["spent"]+a.amount>v["limit"]: raise HTTPException(400,"Недопустимый бай-ин, превышен лимит на вечер или игра уже завершена")
        c.execute("UPDATE players SET spent=spent+? WHERE id=?",(a.amount,pid))
        record(c,pid,"rebuy" if p["spent"] else "buyin",amount=a.amount,table=p["seat_table"])
    return {"ok":True}
@app.post("/api/players/{pid}/finish",dependencies=[Depends(auth)])
def finish(pid:int,a:Amount):
    with closing(db()) as c,c:
        c.execute("BEGIN IMMEDIATE")
        p=c.execute("SELECT * FROM players WHERE id=?",(pid,)).fetchone()
        if not p: raise HTTPException(404, "Игрок не найден")
        if p["final_stack"] is not None or p["spent"]==p["session_start_spent"]: raise HTTPException(400,"Игрок ещё не внёс бай-ин или уже завершил игру")
        t=table_totals(c,p["seat_table"])
        total=(t["in"],t["out"])
        if a.amount>total[0]-total[1]:
            remaining=total[0]-total[1]
            fmt=lambda n: format(n,",").replace(","," ")
            raise HTTPException(400, f"Невозможно завершить игру: за стол внесено {fmt(total[0])} фишек, уже выведено {fmt(total[1])}. Доступно для вывода: {fmt(remaining)}. Вы указали {fmt(a.amount)} (превышение на {fmt(a.amount-remaining)}). Проверьте итоговый стек и внесённые бай-ины всех игроков.")
        others=c.execute("SELECT COUNT(*) FROM players WHERE seat_table=? AND final_stack IS NULL AND id<>? AND spent>session_start_spent AND final_stack IS NULL",(p["seat_table"],pid)).fetchone()[0]
        if not others and a.amount!=total[0]-total[1]: raise HTTPException(400,"Последний игрок должен вывести весь остаток фишек стола")
        c.execute("UPDATE players SET final_stack=? WHERE id=?",(a.amount,pid))
        record(c,pid,"finish",amount=a.amount,table=p["seat_table"])
    return {"ok":True}
@app.post("/api/players/{pid}/rating",dependencies=[Depends(auth)])
def edit_rating(pid:int,a:Amount):
    with closing(db()) as c,c:
        c.execute("BEGIN IMMEDIATE")
        p=c.execute("SELECT * FROM players WHERE id=?",(pid,)).fetchone()
        if not p: raise HTTPException(404,"Игрок не найден")
        s=rules(c)
        visits=[(t["source"],t["spent_at_move"]) for t in c.execute("SELECT * FROM transfers WHERE player_id=? ORDER BY id",(pid,))]
        visits.append((p["seat_table"],p["spent"]))
        previous=0
        for i,spent in visits:
            v=calc(a.amount,i,s)
            if not v["allowed"] or v["max"]<v["min"] or (spent>previous and spent>v["limit"]):
                raise HTTPException(400,"Новый рейтинг не соответствует категории или уже внесённым бай-инам")
            previous=spent
        c.execute("UPDATE players SET rating=? WHERE id=?",(a.amount,pid))
        record(c,pid,"rating",before=p["rating"],after=a.amount)
    return {"ok":True}
@app.post("/api/players/{pid}/reenter",dependencies=[Depends(auth)])
def reenter(pid:int):
    with closing(db()) as c,c:
        c.execute("BEGIN IMMEDIATE")
        p=c.execute("SELECT * FROM players WHERE id=?",(pid,)).fetchone()
        if not p or p["final_stack"] is None: raise HTTPException(409,"Игрок не завершил игру")
        v=calc(p["rating"],p["seat_table"],rules(c))
        if not v["allowed"] or min(v["max"],v["limit"]-p["spent"])<v["min"]: raise HTTPException(409,"Недостаточно лимита для повторного входа")
        if c.execute("SELECT COUNT(*) FROM players WHERE seat_table=? AND final_stack IS NULL",(p["seat_table"],)).fetchone()[0]>=10: raise HTTPException(409,"За столом нет свободных мест")
        # Reentry and its first buy-in are atomic.
        amount=v["min"]
        c.execute("UPDATE players SET previous_cashout=previous_cashout+final_stack,final_stack=NULL,session_start_spent=spent,spent=spent+? WHERE id=?",(amount,pid))
        record(c,pid,"reenter",amount=amount,table=p["seat_table"],cashout=p["final_stack"],baseline=p["session_start_spent"])
    return {"ok":True}

class Undo(BaseModel):
    operation_id:int
@app.post("/api/players/{pid}/undo",dependencies=[Depends(auth)])
def undo(pid:int,a:Undo):
    with closing(db()) as c,c:
        c.execute("BEGIN IMMEDIATE")
        p=c.execute("SELECT * FROM players WHERE id=?",(pid,)).fetchone()
        op=c.execute("SELECT * FROM operations WHERE undone=0 AND kind!='undo' ORDER BY id DESC LIMIT 1").fetchone()
        if not p or not op or op["player_id"]!=pid or op["id"]!=a.operation_id: raise HTTPException(409,"Можно отменить только последнюю операцию всего вечера")
        d=json.loads(op["data"]); k=op["kind"]
        if k in ("buyin","rebuy"):
            if p["final_stack"] is not None or p["spent"]-d["amount"]<p["session_start_spent"]: raise HTTPException(409,"Нельзя отменить бай-ин")
            c.execute("UPDATE players SET spent=spent-? WHERE id=?",(d["amount"],pid))
        elif k=="finish":
            if p["final_stack"]!=d["amount"]: raise HTTPException(409,"Стек изменился")
            c.execute("UPDATE players SET final_stack=NULL WHERE id=?",(pid,))
        elif k=="rating":
            c.execute("UPDATE players SET rating=? WHERE id=?",(d["before"],pid))
        elif k=="transfer":
            t=c.execute("SELECT * FROM transfers WHERE player_id=? ORDER BY id DESC LIMIT 1",(pid,)).fetchone()
            if not t or p["seat_table"]!=d["target"] or t["source"]!=d["source"]: raise HTTPException(409,"Пересадка изменилась")
            c.execute("DELETE FROM transfers WHERE id=?",(t["id"],))
            c.execute("UPDATE players SET seat_table=? WHERE id=?",(d["source"],pid))
        elif k=="reenter":
            c.execute("UPDATE players SET spent=spent-?,previous_cashout=previous_cashout-?,final_stack=?,session_start_spent=? WHERE id=?",(d["amount"],d["cashout"],d["cashout"],d["baseline"],pid))
        else: raise HTTPException(409,"Эту операцию нельзя отменить")
        for i in range(3):
            balance=table_totals(c,i)["balance"]
            seated=c.execute("SELECT COUNT(*) FROM players WHERE seat_table=? AND final_stack IS NULL",(i,)).fetchone()[0]
            playing=c.execute("SELECT COUNT(*) FROM players WHERE seat_table=? AND final_stack IS NULL AND spent>session_start_spent",(i,)).fetchone()[0]
            if balance<0 or seated>10 or (balance and not playing): raise HTTPException(409,"Отмена нарушит баланс или рассадку")
        c.execute("UPDATE operations SET undone=1 WHERE id=?",(op["id"],))
        record(c,pid,"undo",operation=k,operation_id=op["id"])
    return {"ok":True}
@app.get("/api/evenings",dependencies=[Depends(auth)])
def evenings():
    with closing(db()) as c:
        return [{"id":r["id"],"ended_at":r["ended_at"],**json.loads(r["data"])} for r in c.execute("SELECT * FROM evenings ORDER BY id DESC")]
@app.delete("/api/evenings/{eid}",dependencies=[Depends(auth)])
def delete_evening(eid:int):
    with closing(db()) as c,c:
        deleted=c.execute("DELETE FROM evenings WHERE id=?",(eid,))
        if not deleted.rowcount: raise HTTPException(404,"Игровой вечер не найден")
    return {"ok":True}
@app.delete("/api/players/{pid}",dependencies=[Depends(auth)])
def remove(pid:int):
    with closing(db()) as c,c:
        c.execute("BEGIN IMMEDIATE")
        c.execute("DELETE FROM players WHERE id=? AND spent=0",(pid,))
        if not c.total_changes: raise HTTPException(409,"Удалить можно только игрока без внесённых бай-инов")
        c.execute("DELETE FROM transfers WHERE player_id=?",(pid,))
        c.execute("DELETE FROM operations WHERE player_id=?",(pid,))
    return {"ok":True}
@app.delete("/api/players",dependencies=[Depends(auth)])
def clear():
    with closing(db()) as c,c:
        c.execute("BEGIN IMMEDIATE")
        for i in range(3):
            a=c.execute("SELECT COALESCE(SUM(spent),0),COALESCE(SUM(final_stack),0),SUM(CASE WHEN spent>session_start_spent AND final_stack IS NULL THEN 1 ELSE 0 END) FROM players WHERE seat_table=?",(i,)).fetchone()
            if table_totals(c,i)["balance"]!=0 or a[2] or c.execute("SELECT 1 FROM players WHERE seat_table=? AND final_stack IS NULL AND session_start_spent>0",(i,)).fetchone(): raise HTTPException(409,"Сначала завершите игру всех участников и сверяйте баланс фишек каждого стола")
        players=[dict(p) for p in c.execute("SELECT players.*, (SELECT stack FROM transfers WHERE player_id=players.id ORDER BY id DESC LIMIT 1) AS transferred_stack, (SELECT COALESCE(SUM(withdrawn),0) FROM transfers WHERE player_id=players.id) AS withdrawn FROM players ORDER BY id") if p["final_stack"] is not None]
        if players:
            for p in players:
                p["operations"]=operations(c,p["id"])
                p["delta"]=p["final_stack"]+p["previous_cashout"]+p["withdrawn"]-p["spent"]
                p["final_rating"]=p["rating"]+p["delta"]
            snapshot={"players":players,"rules":rules(c).model_dump(),"tables":[table_totals(c,i) for i in range(3)],"transfers":[dict(t) for t in c.execute("SELECT * FROM transfers ORDER BY id")]}
            c.execute("INSERT INTO evenings(data) VALUES(?)",(json.dumps(snapshot,ensure_ascii=False),))
        c.execute("DELETE FROM operations")
        c.execute("DELETE FROM transfers")
        c.execute("DELETE FROM players")
    return {"ok":True}
@app.get("/health")
def health(): return {"status":"ok"}

# Official MONS leaderboard: read-only, persistent last successful snapshot.
mons_lock = threading.Lock()
mons_token = None
mons_attempt = 0
mons_error = False
mons_season = str(UUID(os.getenv("MONS_SEASON_ID", "1579ec86-174c-408f-87eb-cea76322d73a")))
with closing(db()) as c, c:
    c.execute("CREATE TABLE IF NOT EXISTS mons_cache (season TEXT PRIMARY KEY, updated REAL NOT NULL, data TEXT NOT NULL)")
def mons_request(path, payload=None, token=None):
    headers = {"Accept":"application/json"}
    if token: headers["Authorization"] = "Bearer " + token
    if payload is not None: headers["Content-Type"] = "application/json"
    proxy = os.getenv("MONS_PROXY", "").strip()
    opener = build_opener(ProxyHandler({"https": proxy} if proxy else {}))
    logger = logging.getLogger("uvicorn.error")
    for attempt in range(1, 4):
        req = Request("https://monsclub.ru" + path, data=json.dumps(payload).encode() if payload is not None else None, headers=headers)
        try:
            logger.info("MONS %s %s attempt %s/3", req.get_method(), path, attempt)
            with opener.open(req, timeout=20) as response:
                data = json.load(response)
                logger.info("MONS %s HTTP %s", path, response.status)
                return data
        except HTTPError as exc:
            logger.warning("MONS %s HTTP %s", path, exc.code)
            raise
        except (URLError, TimeoutError) as exc:
            reason = exc.reason if isinstance(exc, URLError) else exc
            # Retry only connection timeouts, not proxy authentication or access denials.
            if not isinstance(reason, TimeoutError) or attempt == 3:
                raise
            logger.warning("MONS %s connection timeout; retry in %s sec", path, attempt * 2)
            time.sleep(attempt * 2)
def mons_login():
    phone, pwd = os.getenv("MONS_PHONE"), os.getenv("MONS_PASSWORD")
    if not phone or not pwd: raise RuntimeError("MONS credentials required")
    return mons_request("/api/v1/auth/login/", {"phone":phone,"password":pwd})["tokens"]["access"]

def mons_fetch():
    global mons_token
    logger = logging.getLogger("uvicorn.error")
    path = "/api/v1/rating/seasons/" + mons_season + "/leaderboard/"
    if not mons_token:
        mons_token = mons_login()
    else:
        try:
            raw = mons_request(path, token=mons_token)
        except HTTPError as e:
            if e.code != 401: raise
            mons_token = mons_login()
        else:
            return mons_parse(raw)
    return mons_parse(mons_request(path, token=mons_token))

def mons_parse(raw):
    logger = logging.getLogger("uvicorn.error")
    logger.info("MONS leaderboard response type=%s size=%s", type(raw).__name__, len(raw) if isinstance(raw,(list,dict)) else "n/a")
    if not isinstance(raw,list) or not raw:
        if isinstance(raw,dict):
            logger.warning("MONS leaderboard object keys: %s", sorted(raw.keys()))
        raise ValueError("Invalid leaderboard")
    result = []
    for index, row in enumerate(raw):
        if not isinstance(row,dict):
            logger.warning("MONS invalid row index=%s: expected object", index)
            continue
        name, rating, position = row.get("display_name"), row.get("rating"), row.get("position")
        invalid = []
        if not isinstance(name,str) or not name.strip() or len(name)>80: invalid.append("display_name")
        if type(rating) is not int or not 0<=rating<=1000000000: invalid.append("rating")
        if type(position) is not int: invalid.append("position")
        if invalid:
            logger.warning("MONS invalid row index=%s fields=%s types=%s", index, ",".join(invalid), ",".join(type(row.get(k)).__name__ for k in invalid))
            continue
        result.append({"name":name,"rating":rating,"position":position})
    if not result: raise ValueError("No valid leaderboard rows")
    logger.info("MONS leaderboard accepted=%s skipped=%s", len(result), len(raw)-len(result))
    return result
def mons_snapshot(force=False):
    global mons_attempt, mons_error
    with mons_lock, closing(db()) as c:
        row = c.execute("SELECT updated,data FROM mons_cache WHERE season=?",(mons_season,)).fetchone()
        now = time.time()
        if (force or not row or now-row["updated"]>=1800) and now-mons_attempt>=10:
            mons_attempt = now
            try:
                data = mons_fetch()
                with c:
                    c.execute("INSERT OR REPLACE INTO mons_cache VALUES(?,?,?)",(mons_season,time.time(),json.dumps(data,ensure_ascii=False)))
                mons_error = False
                row = c.execute("SELECT updated,data FROM mons_cache WHERE season=?",(mons_season,)).fetchone()
            except Exception as exc:
                logging.getLogger("uvicorn.error").warning("MONS sync failed: %s (HTTP status: %s)", type(exc).__name__, getattr(exc, "code", "n/a"))
                mons_error = True
        return {"players":json.loads(row["data"]) if row else [],"updated":row["updated"] if row else None,"stale":mons_error or not row or time.time()-row["updated"]>=1800}
@app.get("/api/mons",dependencies=[Depends(auth)])
def mons_list(): return mons_snapshot()
@app.post("/api/mons/sync",dependencies=[Depends(auth)])
def mons_sync(): return mons_snapshot(True)
