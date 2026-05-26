INSERT INTO locations (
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
) VALUES (
	'example-bratislava-shop',
	'Example Bratislava Shop',
	48.1486,
	17.1077,
	'Bratislava, Slovakia',
	'Bratislava',
	'Slovakia',
	'Retail',
	'["ICAN","CASH"]',
	'https://example.com/payment-methods',
	'Website states that PayTo is accepted.',
	'2026-05-26'
);
