import { Hono } from "hono";
import { cors } from "hono/cors";

type Bindings = {
	DB: D1Database;
};

interface LocationRow {
	id: string;
	name: string;
	lat: number;
	lng: number;
	address: string | null;
	city: string | null;
	country: string | null;
	category: string | null;
	payment_methods: string | null;
	source_url: string;
	source_text: string | null;
	verified_at: string | null;
}

interface QueryFilters {
	city?: string;
	country?: string;
	category?: string;
	payment?: string;
}

interface GeoJsonFeature {
	type: "Feature";
	geometry: {
		type: "Point";
		coordinates: [number, number];
	};
	properties: {
		id: string;
		name: string;
		address: string | null;
		city: string | null;
		country: string | null;
		category: string | null;
		payment_methods: string[];
		source_url: string;
		source_text: string | null;
		verified_at: string | null;
	};
}

interface GeoJsonFeatureCollection {
	type: "FeatureCollection";
	features: GeoJsonFeature[];
}

const MAX_QUERY_LENGTH = 120;
const QUERY_KEYS = ["city", "country", "category", "payment"] as const;

const app = new Hono<{ Bindings: Bindings }>();

app.use(
	"*",
	cors({
		origin: "*",
		allowMethods: ["GET", "OPTIONS"],
		allowHeaders: ["Content-Type"],
		maxAge: 86400,
	}),
);

app.get("/", (c) =>
	c.json({
		name: "payto-map",
		service: "PayToonl map API",
		endpoints: [
			"/health",
			"/api/v1/locations",
			"/api/v1/locations.json",
			"/api/v1/locations.csv",
		],
	}),
);

app.get("/health", (c) => c.json({ ok: true }));

app.get("/api/v1/locations", async (c) => {
	const filters = parseAndValidateFilters(c.req.url);
	const rows = await queryLocations(c.env.DB, filters);
	return c.json(toGeoJson(rows));
});

app.get("/api/v1/locations.json", async (c) => {
	const filters = parseAndValidateFilters(c.req.url);
	const rows = await queryLocations(c.env.DB, filters);
	return c.json(toGeoJson(rows));
});

app.get("/api/v1/locations.csv", async (c) => {
	const filters = parseAndValidateFilters(c.req.url);
	const rows = await queryLocations(c.env.DB, filters);
	return new Response(rowsToCsv(rows), {
		headers: {
			"content-type": "text/csv; charset=utf-8",
			"content-disposition": "inline; filename=\"locations.csv\"",
		},
	});
});

app.notFound((c) => c.json({ error: "Not found" }, 404));

app.onError((error, c) => {
	console.error("Request failed", error);

	if (error instanceof HttpError) {
		return c.json({ error: error.message }, error.status);
	}

	return c.json({ error: "Internal server error" }, 500);
});

export default app;

class HttpError extends Error {
	readonly status: number;

	constructor(status: number, message: string) {
		super(message);
		this.name = "HttpError";
		this.status = status;
	}
}

function parseAndValidateFilters(requestUrl: string): QueryFilters {
	const url = new URL(requestUrl);
	const filters: QueryFilters = {};

	for (const key of QUERY_KEYS) {
		const values = url.searchParams.getAll(key);
		if (values.length > 1) {
			throw new HttpError(400, `Duplicate query parameter: ${key}`);
		}

		const rawValue = values[0]?.trim();
		if (!rawValue) {
			continue;
		}

		validateQueryValue(key, rawValue);
		filters[key] = rawValue;
	}

	return filters;
}

function validateQueryValue(key: string, value: string): void {
	if (value.length > MAX_QUERY_LENGTH) {
		throw new HttpError(400, `${key} is too long`);
	}

	if (!/^[\p{L}\p{N}\s\-+.,()'/&]+$/u.test(value)) {
		throw new HttpError(400, `${key} contains unsupported characters`);
	}
}

async function queryLocations(db: D1Database, filters: QueryFilters): Promise<LocationRow[]> {
	let sql = `
		SELECT
			id,
			name,
			lat,
			lng,
			address,
			city,
			country,
			category,
			payment_methods,
			source_url,
			source_text,
			verified_at
		FROM locations
		WHERE is_active = 1
	`;

	const bindings: string[] = [];

	if (filters.city) {
		sql += " AND city = ?";
		bindings.push(filters.city);
	}

	if (filters.country) {
		sql += " AND country = ?";
		bindings.push(filters.country);
	}

	if (filters.category) {
		sql += " AND category = ?";
		bindings.push(filters.category);
	}

	if (filters.payment) {
		sql += " AND EXISTS (SELECT 1 FROM json_each(COALESCE(payment_methods, '[]')) WHERE value = ?)";
		bindings.push(filters.payment);
	}

	sql += " ORDER BY country ASC, city ASC, name ASC";

	const result = await db
		.prepare(sql)
		.bind(...bindings)
		.all<LocationRow>();

	if (!result.success) {
		throw new Error("Failed to query locations");
	}

	return result.results;
}

function toGeoJson(rows: LocationRow[]): GeoJsonFeatureCollection {
	return {
		type: "FeatureCollection",
		features: rows.map((row) => ({
			type: "Feature",
			geometry: {
				type: "Point",
				coordinates: [row.lng, row.lat],
			},
			properties: {
				id: row.id,
				name: row.name,
				address: row.address,
				city: row.city,
				country: row.country,
				category: row.category,
				payment_methods: parsePaymentMethods(row.payment_methods),
				source_url: row.source_url,
				source_text: row.source_text,
				verified_at: row.verified_at,
			},
		})),
	};
}

function parsePaymentMethods(raw: string | null): string[] {
	if (!raw) {
		return [];
	}

	try {
		const parsed = JSON.parse(raw) as unknown;
		if (!Array.isArray(parsed)) {
			return [];
		}

		return parsed.filter((value): value is string => typeof value === "string");
	} catch {
		return [];
	}
}

function rowsToCsv(rows: LocationRow[]): string {
	const headers = [
		"id",
		"name",
		"lat",
		"lng",
		"address",
		"city",
		"country",
		"category",
		"payment_methods",
		"source_url",
		"source_text",
		"verified_at",
	];

	const lines = rows.map((row) =>
		[
			row.id,
			row.name,
			row.lat.toString(),
			row.lng.toString(),
			row.address ?? "",
			row.city ?? "",
			row.country ?? "",
			row.category ?? "",
			JSON.stringify(parsePaymentMethods(row.payment_methods)),
			row.source_url,
			row.source_text ?? "",
			row.verified_at ?? "",
		]
			.map(escapeCsv)
			.join(","),
	);

	return [headers.join(","), ...lines].join("\n");
}

function escapeCsv(value: string): string {
	return `"${value.replaceAll("\"", "\"\"")}"`;
}
