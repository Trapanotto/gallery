"""Resource checks for the local production build before entering the gallery."""


def check_entry_budget(page):
    sizes = page.evaluate(r"""() => {
        const resources = performance.getEntriesByType('resource')
            .filter(r => new URL(r.name).origin === location.origin);
        return {
            bytes: resources.reduce((n,r) => n + r.encodedBodySize, 0),
            covers: resources.filter(r => r.name.endsWith('/landscape/cover.webp')).length,
            remoteDecor: resources.filter(r => /\/(rock_moss_set_01|horse_statue_01|shrub_02)\.glb$/.test(r.name)).length
        };
    }""")
    assert 0 < sizes["bytes"] < 10_000_000, sizes
    assert sizes["covers"] <= 1 and not sizes["remoteDecor"], sizes
    print("PASS: entry budget", sizes, flush=True)
