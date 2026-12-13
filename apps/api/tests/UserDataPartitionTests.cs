using BullionIQ.Api;
using Xunit;

namespace BullionIQ.Api.Tests;

public class UserDataPartitionTests
{
    [Fact]
    public void Uses_verified_user_id_as_partition_key()
    {
        Assert.Equal("user-a", UserDataPartition.ForUser("user-a"));
        Assert.Equal("user-b", UserDataPartition.ForUser("user-b"));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData(" ")]
    public void Rejects_missing_user_id(string? userId)
    {
        Assert.Throws<ArgumentException>(() => UserDataPartition.ForUser(userId!));
    }

    [Fact]
    public void Different_users_never_share_partition_key()
    {
        var first = UserDataPartition.ForUser("account-001");
        var second = UserDataPartition.ForUser("account-002");

        Assert.NotEqual(first, second);
    }

    [Fact]
    public void Accepts_exact_user_partition_path()
    {
        UserDataPartition.ValidateContainerPath("/userId");
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("/id")]
    [InlineData("/UserId")]
    [InlineData("/userId/")]
    public void Rejects_incorrect_container_partition_path(string? path)
    {
        Assert.Throws<InvalidOperationException>(() => UserDataPartition.ValidateContainerPath(path));
    }
}
