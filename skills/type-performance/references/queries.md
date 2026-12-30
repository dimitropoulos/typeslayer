# Queries to start from

For the `query` tool. It's SQLite, only `SELECT` works, and it shows 200 rows at most, so let the query count and group. The description of the tool has all tables and columns. Everything is about the last benchmark.

`path` is relative to where the server runs, and `package` is NULL for the project's own code.

## Where does the time go?

By what the compiler was doing, without counting anything twice:

```sql
SELECT name, COUNT(*) AS times, ROUND(SUM(self_ms), 1) AS ms
FROM slice GROUP BY name ORDER BY ms DESC LIMIT 15
```

By package, to see how much of it is in dependencies:

```sql
SELECT COALESCE(package, '(this project)') AS package, COUNT(*) AS files, ROUND(SUM(check_ms), 1) AS ms
FROM file GROUP BY package ORDER BY ms DESC LIMIT 15
```

Files where many small things add up, instead of a few slow ones:

```sql
SELECT f.path, ROUND(f.dur_ms, 1) AS ms, ROUND(f.self_ms, 1) AS ms_of_small_things
FROM slice f WHERE f.name = 'checkSourceFile' ORDER BY f.self_ms DESC LIMIT 15
```

## What was compared?

The slowest comparisons, with the code that needed them:

```sql
SELECT ROUND(c.dur_ms, 1) AS ms, p.path, p.line,
  COALESCE(a.name, SUBSTR(a.display, 1, 80), a.kind) AS source,
  COALESCE(b.name, SUBSTR(b.display, 1, 80), b.kind) AS target
FROM slice c
JOIN slice p ON p.id = c.parent_id
LEFT JOIN type a ON a.id = c.source_id
LEFT JOIN type b ON b.id = c.target_id
WHERE c.name = 'structuredTypeRelatedTo'
ORDER BY c.dur_ms DESC LIMIT 15
```

## What makes so many types?

By declaration. This is the best place to look if there are too many types:

```sql
SELECT name, path, line, COUNT(*) AS types
FROM type WHERE path IS NOT NULL AND package IS NULL
GROUP BY path, line, name ORDER BY types DESC LIMIT 20
```

By file, also of dependencies:

```sql
SELECT path, package, COUNT(*) AS types
FROM type WHERE path IS NOT NULL
GROUP BY path ORDER BY types DESC LIMIT 20
```

The type arguments that one declaration is used with. What's different between them is why there are so many. Replace `Array`:

```sql
SELECT COALESCE(argument.name, SUBSTR(argument.display, 1, 80), argument.kind) AS argument, COUNT(*) AS times
FROM type t
JOIN relation r ON r.source_id = t.id AND r.kind IN ('typeArguments', 'aliasTypeArguments')
JOIN type argument ON argument.id = r.target_id
WHERE t.name = 'Array'
GROUP BY argument ORDER BY times DESC LIMIT 20
```

## What does this type belong to?

Everything that's made of one type, by how. Replace the number:

```sql
SELECT r.kind, COUNT(*) AS times, MIN(COALESCE(t.name, SUBSTR(t.display, 1, 80), t.kind)) AS example
FROM relation r JOIN type t ON t.id = r.source_id
WHERE r.target_id = 100
GROUP BY r.kind ORDER BY times DESC
```

All that a type is made of, up to four levels deep:

```sql
WITH RECURSIVE part(id, depth) AS (
  SELECT 100, 0
  UNION
  SELECT r.target_id, part.depth + 1
  FROM part JOIN relation r ON r.source_id = part.id
  WHERE part.depth < 4
)
SELECT part.depth, t.kind, COUNT(DISTINCT t.id) AS types
FROM part JOIN type t ON t.id = part.id
GROUP BY part.depth, t.kind ORDER BY part.depth, types DESC
```

## What did the compiler give up on?

```sql
SELECT s.name, COUNT(*) AS times, MIN(COALESCE(p.path, s.path)) AS path, MIN(COALESCE(p.line, s.line)) AS line
FROM slice s LEFT JOIN slice p ON p.id = s.parent_id
WHERE s.name LIKE '%DepthLimit' GROUP BY s.name ORDER BY times DESC
```

## What's unusually large?

```sql
SELECT kind, COALESCE(name, SUBSTR(display, 1, 80)) AS type, path, line,
  MAX(COALESCE(union_members, 0), COALESCE(intersection_members, 0)) AS members, display_bytes
FROM type WHERE package IS NULL AND path IS NOT NULL
ORDER BY members DESC, display_bytes DESC LIMIT 20
```
