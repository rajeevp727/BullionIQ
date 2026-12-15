using BullionIQ.Api;
using Xunit;

namespace BullionIQ.Api.Tests;

public sealed class PrivateStoragePolicyTests : IDisposable
{
    private readonly string root = Path.Combine(Path.GetTempPath(), "bullion-policy-" + Guid.NewGuid().ToString("N"));

    [Fact]
    public void Allows_private_sibling_but_rejects_repository_and_public_roots()
    {
        var repository = Path.Combine(root, "repo");
        var app = Path.Combine(repository, "apps", "api");
        var web = Path.Combine(root, "public");
        Directory.CreateDirectory(Path.Combine(repository, ".git"));
        Directory.CreateDirectory(app);
        Directory.CreateDirectory(web);
        var privatePath = Path.Combine(root, "private");
        Assert.Equal(privatePath, PrivateStoragePolicy.Validate(privatePath, app, web));
        foreach (var path in new[] { root, repository, app, web, Path.Combine(repository, "data"), Path.Combine(web, "nested"), Path.Combine(app, "..", "api", "private"), "relative" })
            Assert.Throws<InvalidOperationException>(() => PrivateStoragePolicy.Validate(path, app, web));
        Assert.False(Directory.Exists(privatePath));
    }

    [Fact]
    public void Rejects_directory_symlink_even_if_target_is_outside_repository()
    {
        if (OperatingSystem.IsWindows()) return; // Creating symlinks can require privileges.
        var app = Path.Combine(root, "app");
        var target = Path.Combine(root, "target");
        var link = Path.Combine(root, "link");
        Directory.CreateDirectory(app);
        Directory.CreateDirectory(target);
        Directory.CreateSymbolicLink(link, target);
        Assert.Throws<InvalidOperationException>(() => PrivateStoragePolicy.Validate(Path.Combine(link, "private"), app, null));
    }

    [Fact]
    public void Recognizes_worktree_git_file_and_does_not_confuse_path_prefixes()
    {
        var repository = Path.Combine(root, "repo");
        var app = Path.Combine(repository, "api");
        Directory.CreateDirectory(app);
        File.WriteAllText(Path.Combine(repository, ".git"), "gitdir: elsewhere");
        Assert.Throws<InvalidOperationException>(() => PrivateStoragePolicy.Validate(Path.Combine(repository, "private"), app, null));
        var sibling = Path.Combine(root, "repo-private");
        Assert.Equal(sibling, PrivateStoragePolicy.Validate(sibling, app, null));
    }

    public void Dispose()
    {
        if (Directory.Exists(root)) Directory.Delete(root, true);
    }
}
