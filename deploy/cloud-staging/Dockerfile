FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY apps/api/BullionIQ.Api.csproj apps/api/
RUN dotnet restore apps/api/BullionIQ.Api.csproj
COPY apps/api/ apps/api/
RUN dotnet publish apps/api/BullionIQ.Api.csproj --no-restore --configuration Release --output /out

FROM mcr.microsoft.com/dotnet/aspnet:10.0
WORKDIR /app
COPY --from=build /out/ .
ENV ASPNETCORE_ENVIRONMENT=Production \
    ASPNETCORE_URLS=http://0.0.0.0:10000 \
    Storage__Provider=UnifiedJson \
    Storage__JsonDirectory=/var/lib/bullioniq/private-unified
EXPOSE 10000
USER $APP_UID
ENTRYPOINT ["dotnet", "BullionIQ.Api.dll"]
